import "server-only";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../db/client";
import { analyses, projects, tasks, commitsIndex, filesIndex } from "../db/schema";
import {
  claimNextJob,
  completeJob,
  updateAgentRun,
  appendAgentRunLog,
  type JobPayload,
} from "./queue";
import { analyzeCodebase } from "../agents/codebase-analyzer";
import { analyzeCommitChanges } from "../agents/commit-analyzer";
import { decomposeTasks, type TaskNode } from "../agents/task-decomposer";
import { readCommitDiffSnippets, readGitLog, walkAndIndexFiles } from "../git/client";

let workerStarted = false;
let tickTimer: NodeJS.Timeout | null = null;

export function startWorker(intervalMs = 2000) {
  if (workerStarted) return;
  workerStarted = true;
  const tick = async () => {
    try {
      await processOnce();
    } catch (err) {
      console.error("[worker] tick error:", err);
    }
    tickTimer = setTimeout(tick, intervalMs);
  };
  tick();
}

export function stopWorker() {
  workerStarted = false;
  if (tickTimer) clearTimeout(tickTimer);
  tickTimer = null;
}

async function processOnce() {
  const job = claimNextJob();
  if (!job) return;
  console.log(`[worker] claimed job ${job.id} kind=${job.kind}`);
  try {
    const payload = JSON.parse(job.payload) as JobPayload[keyof JobPayload];
    switch (job.kind) {
      case "analyze_project":
        await handleAnalyze(payload as JobPayload["analyze_project"]);
        break;
      case "decompose_tasks":
        await handleDecompose(payload as JobPayload["decompose_tasks"]);
        break;
      case "sync_commits":
        await handleSyncCommits(payload as JobPayload["sync_commits"]);
        break;
      default:
        throw new Error(`unknown job kind ${job.kind}`);
    }
    completeJob(job.id);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[worker] job ${job.id} failed:`, msg);
    completeJob(job.id, msg);
  }
}

async function handleAnalyze(payload: JobPayload["analyze_project"]) {
  const { projectId, runId } = payload;
  updateAgentRun(runId, { status: "running", startedAt: new Date() });
  appendAgentRunLog(runId, { kind: "info", message: "开始扫描本地文件" });
  let recentCommits: Awaited<ReturnType<typeof readGitLog>> = [];

  // 先同步 commits 和 files
  try {
    const log = await readGitLog(projectId, 50);
    recentCommits = log;
    db.delete(commitsIndex).where(eq(commitsIndex.projectId, projectId)).run();
    for (const c of log) {
      db.insert(commitsIndex)
        .values({
          id: randomUUID(),
          projectId,
          sha: c.sha,
          author: c.author,
          email: c.email,
          message: c.message,
          committedAt: c.committedAt,
          filesChangedJson: JSON.stringify(c.filesChanged),
        })
        .run();
    }
    appendAgentRunLog(runId, { kind: "info", message: `索引了 ${log.length} 条 commit` });
  } catch (err) {
    appendAgentRunLog(runId, {
      kind: "warn",
      message: `commit 索引失败（不阻塞）：${err instanceof Error ? err.message : String(err)}`,
    });
  }

  try {
    appendAgentRunLog(runId, {
      kind: "info",
      message: "开始文件与语言索引（大仓库走快速扫描）",
    });
    const walk = await walkAndIndexFiles(projectId);
    db.delete(filesIndex).where(eq(filesIndex.projectId, projectId)).run();
    for (const f of walk.files) {
      db.insert(filesIndex)
        .values({
          id: randomUUID(),
          projectId,
          path: f.path,
          language: f.language,
          lines: f.lines,
        })
        .run();
    }
    appendAgentRunLog(runId, {
      kind: "info",
      message: `索引了 ${walk.totalFiles} 个文件 · 识别 ${walk.languages.length} 种语言`,
    });
  } catch (err) {
    appendAgentRunLog(runId, {
      kind: "warn",
      message: `文件索引失败：${err instanceof Error ? err.message : String(err)}`,
    });
  }

  // 让 Claude 生成概览
  const analysisId = randomUUID();
  db.insert(analyses)
    .values({
      id: analysisId,
      projectId,
      type: "overview",
      status: "running",
      startedAt: new Date(),
    })
    .run();

  try {
    const commitCandidates = recentCommits.slice(0, 15);
    const diffSnippets = await readCommitDiffSnippets(
      projectId,
      commitCandidates.map((c) => c.sha),
      6_000
    );
    const diffBySha = new Map(diffSnippets.map((d) => [d.sha, d]));
    const commitInputs = commitCandidates.map((c) => {
      const diff = diffBySha.get(c.sha);
      return {
        sha: c.sha,
        message: c.message,
        committedAt: c.committedAt.toISOString(),
        filesChanged: diff?.filesChanged?.length ? diff.filesChanged : c.filesChanged,
        diff: diff?.diff ?? "",
      };
    });

    appendAgentRunLog(runId, { kind: "info", message: "开始并行执行主分析与提交差异分析" });

    const [overviewResult, commitResult] = await Promise.all([
      analyzeCodebase({
        projectId,
        onEvent: (e) => appendAgentRunLog(runId, e),
      }),
      analyzeCommitChanges({
        projectId,
        commits: commitInputs,
        onEvent: (e) => {
          if (e.kind === "assistant_text" && e.content) {
            appendAgentRunLog(runId, { ...e, content: `[提交分析] ${e.content}` });
            return;
          }
          appendAgentRunLog(runId, e);
        },
      }),
    ]);

    const merged = {
      ...overviewResult.overview,
      languageBreakdown: overviewResult.languageBreakdown,
      totalFiles: overviewResult.totalFiles,
      commitLabels: commitResult.labels,
    };

    db.update(analyses)
      .set({
        status: "done",
        resultJson: JSON.stringify(merged),
        tokenUsage: overviewResult.tokenUsage + commitResult.tokenUsage,
        costUsd: overviewResult.costUsdCents + commitResult.costUsdCents,
        finishedAt: new Date(),
      })
      .where(eq(analyses.id, analysisId))
      .run();

    db.update(projects)
      .set({ lastSyncedAt: new Date(), updatedAt: new Date() })
      .where(eq(projects.id, projectId))
      .run();

    updateAgentRun(runId, {
      status: "done",
      output: {
        analysisId,
        overviewSummary: overviewResult.overview.projectOverview || overviewResult.overview.oneLineDescription,
        commitLabelCount: commitResult.labels.length,
      },
      tokenUsage: overviewResult.tokenUsage + commitResult.tokenUsage,
      costUsdCents: overviewResult.costUsdCents + commitResult.costUsdCents,
      finishedAt: new Date(),
    });
    appendAgentRunLog(runId, { kind: "done", message: "分析完成" });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const rawOutput = (err as Error & { rawOutput?: string; rawJson?: unknown }).rawOutput;
    const rawJson = (err as Error & { rawJson?: unknown }).rawJson;
    db.update(analyses)
      .set({ status: "failed", error: msg, finishedAt: new Date() })
      .where(eq(analyses.id, analysisId))
      .run();
    updateAgentRun(runId, {
      status: "failed",
      error: msg,
      output: rawOutput || rawJson ? { rawOutput, rawJson } : undefined,
      finishedAt: new Date(),
    });
    appendAgentRunLog(runId, { kind: "error", message: msg });
    throw err;
  }
}

async function handleDecompose(payload: JobPayload["decompose_tasks"]) {
  const { projectId, goal, runId } = payload;
  updateAgentRun(runId, { status: "running", startedAt: new Date() });
  try {
    const result = await decomposeTasks({
      projectId,
      goal,
      onEvent: (e) => appendAgentRunLog(runId, e),
    });

    // 把任务树写进 DB
    const inserted = insertTaskTree(projectId, runId, result.result.tasks, null);

    updateAgentRun(runId, {
      status: "done",
      output: {
        // Persist the overall decomposition title and first task title for UI display/debugging
        title: result.result.title,
        firstTaskTitle: result.result.tasks?.[0]?.title ?? null,
        summary: result.result.summary,
        taskDescription: result.result.taskDescription,
        executionSteps: result.result.executionSteps,
        stepGraphMermaid: result.result.stepGraphMermaid,
        stepGraphNodeColors: result.result.stepGraphNodeColors,
        taskCount: inserted,
      },
      tokenUsage: result.tokenUsage,
      costUsdCents: result.costUsdCents,
      finishedAt: new Date(),
    });
    appendAgentRunLog(runId, { kind: "done", message: `生成 ${inserted} 个任务` });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const rawOutput = (err as Error & { rawOutput?: string; rawJson?: unknown }).rawOutput;
    const rawJson = (err as Error & { rawJson?: unknown }).rawJson;
    updateAgentRun(runId, {
      status: "failed",
      error: msg,
      output: rawOutput || rawJson ? { rawOutput, rawJson } : undefined,
      finishedAt: new Date(),
    });
    appendAgentRunLog(runId, { kind: "error", message: msg });
    throw err;
  }
}

function insertTaskTree(
  projectId: string,
  createdFromAnalysisId: string,
  nodes: TaskNode[],
  parentId: string | null
): number {
  let count = 0;
  nodes.forEach((node, idx) => {
    const id = randomUUID();
    db.insert(tasks)
      .values({
        id,
        projectId,
        parentId,
        createdFromAnalysisId,
        title: node.title,
        description: node.description,
        status: "backlog",
        priority: node.priority,
        estimateHours: node.estimateHours,
        labelsJson: JSON.stringify(node.labels),
        orderInColumn: idx,
      })
      .run();
    count++;
    if (node.children.length) {
      count += insertTaskTree(projectId, createdFromAnalysisId, node.children, id);
    }
  });
  return count;
}

async function handleSyncCommits(payload: JobPayload["sync_commits"]) {
  const { projectId } = payload;
  const log = await readGitLog(projectId, 50);
  db.delete(commitsIndex).where(eq(commitsIndex.projectId, projectId)).run();
  for (const c of log) {
    db.insert(commitsIndex)
      .values({
        id: randomUUID(),
        projectId,
        sha: c.sha,
        author: c.author,
        email: c.email,
        message: c.message,
        committedAt: c.committedAt,
        filesChangedJson: JSON.stringify(c.filesChanged),
      })
      .run();
  }
}
