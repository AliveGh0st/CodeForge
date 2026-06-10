"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { agentRuns, analyses, projects, tasks } from "@/lib/db/schema";
import {
  cloneRepo,
  getRepoPath,
  isRemoteGitUrl,
  normalizeLocalRepoInput,
  validateLocalRepo,
} from "@/lib/git/client";
import { createAgentRun, enqueue } from "@/lib/jobs/queue";
import { getSetting } from "@/lib/db/queries";
import { tryDecrypt } from "@/lib/crypto";
import fs from "node:fs/promises";
import path from "node:path";

function parseGitUrl(url: string): { name: string; provider: string } {
  if (!isRemoteGitUrl(url)) {
    // 本地路径：项目名取目录名（兼容反斜杠/正斜杠/结尾分隔符）
    const localPath = normalizeLocalRepoInput(url);
    const name = path.basename(localPath.replace(/[\\/]+$/, "")) || "project";
    return { name, provider: "local" };
  }
  const clean = url.replace(/\.git$/, "").replace(/\/$/, "");
  const parts = clean.split("/");
  const name = parts[parts.length - 1] ?? "project";
  let provider = "other";
  if (url.includes("github.com")) provider = "github";
  else if (url.includes("gitlab.com")) provider = "gitlab";
  else if (url.includes("bitbucket.org")) provider = "bitbucket";
  return { name, provider };
}

export async function createProject(formData: FormData) {
  const gitUrl = String(formData.get("gitUrl") ?? "").trim();
  const descriptionRaw = String(formData.get("description") ?? "").trim();
  if (!gitUrl) return { ok: false, error: "请输入 Git URL 或本地仓库路径" };

  const isLocal = !isRemoteGitUrl(gitUrl);
  if (isLocal) {
    const check = validateLocalRepo(gitUrl);
    if (!check.ok) return { ok: false, error: check.error };
  }

  const { name, provider } = parseGitUrl(gitUrl);
  const projectId = randomUUID();

  // 本地仓库不需要凭证
  const githubPatEncrypted = isLocal ? null : await getSetting("github_pat");
  const token = githubPatEncrypted ? tryDecrypt(githubPatEncrypted) ?? undefined : undefined;

  let localPath: string;
  let defaultBranch: string;
  try {
    const result = await cloneRepo({
      gitUrl,
      projectId,
      token,
      depth: 100,
    });
    localPath = result.localPath;
    defaultBranch = result.defaultBranch;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, error: `clone 失败: ${msg}` };
  }

  db.insert(projects)
    .values({
      id: projectId,
      name,
      description: descriptionRaw || null,
      gitUrl,
      localPath,
      defaultBranch,
      provider,
    })
    .run();

  // 入队「分析项目」
  const runId = createAgentRun({ projectId, kind: "analyze_project" });
  enqueue("analyze_project", { projectId, runId });

  revalidatePath("/");
  redirect(`/projects/${projectId}?runId=${runId}`);
}

export async function triggerAnalysis(projectId: string) {
  // 清空旧的概览分析，避免“重新分析”期间页面继续展示旧结果
  db.delete(analyses)
    .where(and(eq(analyses.projectId, projectId), eq(analyses.type, "overview")))
    .run();

  const runId = createAgentRun({ projectId, kind: "analyze_project" });
  enqueue("analyze_project", { projectId, runId });
  revalidatePath(`/projects/${projectId}`);
  return { ok: true, runId };
}

export async function triggerDecompose(projectId: string, goal: string) {
  if (!goal.trim()) return { ok: false as const, error: "请填写项目目标" };
  const runId = createAgentRun({ projectId, kind: "decompose_tasks", input: { goal } });
  enqueue("decompose_tasks", { projectId, goal, runId });
  revalidatePath(`/projects/${projectId}/goals`);
  revalidatePath(`/projects/${projectId}/tasks`);
  return { ok: true as const, runId };
}

export async function retriggerDecomposeFromLatestGoal(projectId: string) {
  const latestRun = db
    .select()
    .from(agentRuns)
    .where(and(eq(agentRuns.projectId, projectId), eq(agentRuns.kind, "decompose_tasks")))
    .orderBy(desc(agentRuns.createdAt))
    .get();

  if (!latestRun?.input) {
    return { ok: false as const, error: "没有找到可复用的拆解目标，请先执行一次 AI 拆解任务" };
  }

  let goal = "";
  try {
    const input = JSON.parse(latestRun.input) as { goal?: string };
    goal = String(input.goal ?? "").trim();
  } catch {
    goal = "";
  }

  if (!goal) {
    return { ok: false as const, error: "没有找到可复用的拆解目标，请先执行一次 AI 拆解任务" };
  }

  db.delete(tasks).where(eq(tasks.projectId, projectId)).run();

  const runId = createAgentRun({ projectId, kind: "decompose_tasks", input: { goal } });
  enqueue("decompose_tasks", { projectId, goal, runId });
  revalidatePath(`/projects/${projectId}/goals`);
  revalidatePath(`/projects/${projectId}/tasks`);
  return { ok: true as const, runId };
}

export async function deleteProject(projectId: string) {
  const target = getRepoPath(projectId);
  try {
    await fs.rm(target, { recursive: true, force: true });
  } catch {
    // ignore
  }
  db.delete(projects).where(eq(projects.id, projectId)).run();
  revalidatePath("/");
  redirect("/");
}
