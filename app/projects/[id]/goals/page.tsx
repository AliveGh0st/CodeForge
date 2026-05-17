import { notFound } from "next/navigation";
import { getProject, getTasksForProject, getAgentRunsForProject } from "@/lib/db/queries";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ArrowRight, Eye, GitBranch, Layers3, ListTodo, Sparkles, CheckCircle2, Clock3 } from "lucide-react";
import { CreateGoalTrigger } from "./create-goal-trigger";
import { AgentRunStream } from "@/components/agent/agent-run-stream";
import { TaskRow } from "../tasks/task-row";
import type { Task } from "@/lib/db/schema";
import Link from "next/link";
import { DeleteGoalButton } from "./delete-goal-button";

export const dynamic = "force-dynamic";

export default async function GoalsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const project = await getProject(id);
  if (!project) notFound();

  const allTasks = await getTasksForProject(id);
  const recentRuns = await getAgentRunsForProject(id, 50);
  const runningGoalDecompose = recentRuns.find(
    (run) => run.kind === "decompose_tasks" && (run.status === "running" || run.status === "pending")
  );
  const goalGroups = groupTasksByGoal(allTasks, recentRuns);
  const statusCounts = {
    backlog: allTasks.filter((task) => task.status === "backlog").length,
    todo: allTasks.filter((task) => task.status === "todo").length,
    doing: allTasks.filter((task) => task.status === "doing").length,
    review: allTasks.filter((task) => task.status === "review").length,
    done: allTasks.filter((task) => task.status === "done").length,
  };
  const totalTopLevelSteps = goalGroups.reduce((sum, goal) => sum + goal.topLevelCount, 0);
  const activeGoals = goalGroups.filter((goal) => goal.totalTasks > 0).length;

  return (
    <div className="container space-y-6 py-8">
      <Card className="overflow-hidden border-border/60 bg-gradient-to-br from-card via-card to-primary/5 shadow-[0_20px_60px_rgba(0,0,0,0.08)]">
        <CardContent className="p-6 md:p-8">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-3xl space-y-4">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Badge variant="secondary" className="rounded-full px-3 py-1">开发目标工作台</Badge>
                <span className="inline-flex items-center gap-1">
                  <GitBranch className="h-3.5 w-3.5" />
                  目标与任务树总览
                </span>
                <Link href={`/projects/${id}/kanban`} className="inline-flex items-center gap-1 text-primary hover:underline">
                  <Layers3 className="h-3.5 w-3.5" />
                  切到看板
                </Link>
              </div>

              <div className="space-y-3">
                <h2 className="text-3xl font-semibold tracking-tight md:text-4xl">开发目标（Goals）</h2>
              </div>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row lg:flex-col xl:flex-row">
              <CreateGoalTrigger projectId={id} />
            </div>
          </div>

          <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-2xl border bg-background/70 p-4 backdrop-blur">
              <div className="flex items-center gap-2 text-xs uppercase tracking-[0.16em] text-muted-foreground">
                <Sparkles className="h-4 w-4" />
                目标数量
              </div>
              <div className="mt-2 text-3xl font-semibold tracking-tight">{goalGroups.length}</div>
            </div>

            <div className="rounded-2xl border bg-background/70 p-4 backdrop-blur">
              <div className="flex items-center gap-2 text-xs uppercase tracking-[0.16em] text-muted-foreground">
                <ListTodo className="h-4 w-4" />
                步骤总数
              </div>
              <div className="mt-2 text-3xl font-semibold tracking-tight">{allTasks.length}</div>
            </div>

            <div className="rounded-2xl border bg-background/70 p-4 backdrop-blur">
              <div className="flex items-center gap-2 text-xs uppercase tracking-[0.16em] text-muted-foreground">
                <GitBranch className="h-4 w-4" />
                一级步骤
              </div>
              <div className="mt-2 text-3xl font-semibold tracking-tight">{totalTopLevelSteps}</div>
            </div>

            <div className="rounded-2xl border bg-background/70 p-4 backdrop-blur">
              <div className="flex items-center gap-2 text-xs uppercase tracking-[0.16em] text-muted-foreground">
                <Layers3 className="h-4 w-4" />
                活跃目标
              </div>
              <div className="mt-2 text-3xl font-semibold tracking-tight">{activeGoals}</div>
            </div>
          </div>
        </CardContent>
      </Card>

      {runningGoalDecompose && (
        <Card className="border-primary/40 bg-primary/5 shadow-[0_12px_40px_rgba(0,0,0,0.05)]">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-primary/10 text-primary">
                <Sparkles className="h-3.5 w-3.5" />
              </span>
              拆解中...
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            <AgentRunStream runId={runningGoalDecompose.id} />
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 xl:grid-cols-12 xl:items-start">
        <Card className="xl:col-span-8 overflow-hidden border-border/60 bg-card/80 shadow-[0_16px_50px_rgba(0,0,0,0.06)] backdrop-blur">
          <CardHeader className="border-b bg-muted/20 pb-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base">开发目标总览</CardTitle>
              </div>
              <Badge variant="outline" className="rounded-full px-3 py-1 text-xs">
                {goalGroups.length} 个目标
              </Badge>
            </div>
          </CardHeader>

          <CardContent className="space-y-4 p-0">
            <div className="grid gap-3 border-b px-5 py-4 sm:grid-cols-3">
              <div className="rounded-xl border bg-background/60 px-3 py-3">
                <div className="text-xs text-muted-foreground">待办</div>
                <div className="mt-1 text-2xl font-semibold tracking-tight">{statusCounts.backlog}</div>
              </div>
              <div className="rounded-xl border bg-background/60 px-3 py-3">
                <div className="text-xs text-muted-foreground">进行中</div>
                <div className="mt-1 text-2xl font-semibold tracking-tight">{statusCounts.doing}</div>
              </div>
              <div className="rounded-xl border bg-background/60 px-3 py-3">
                <div className="text-xs text-muted-foreground">已完成</div>
                <div className="mt-1 text-2xl font-semibold tracking-tight">{statusCounts.done}</div>
              </div>
            </div>

            {goalGroups.length === 0 && !runningGoalDecompose ? (
              <div className="px-5 py-12 text-center">
                <p className="mb-2 text-muted-foreground">还没有开发目标</p>
                <p className="text-sm text-muted-foreground">创建一个目标，Claude 会自动生成目标下的任务树</p>
              </div>
            ) : (
              <div className="divide-y">
                {goalGroups.map((goal) => (
                  <div key={goal.id} className="group px-5 py-4 transition-colors hover:bg-muted/20">
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                      <div className="min-w-0 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="truncate text-[15px] font-semibold leading-6">{goal.title}</h3>
                          <Badge variant="secondary" className="rounded-full px-2.5 py-0.5 text-[10px]">
                            {goal.totalTasks} 步骤
                          </Badge>
                          {goal.canRerun ? (
                            <Badge variant="outline" className="rounded-full px-2.5 py-0.5 text-[10px]">
                              可重新拆解
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="rounded-full px-2.5 py-0.5 text-[10px]">
                              历史手动任务
                            </Badge>
                          )}
                        </div>

                        {goal.summary && (
                          <p className="max-w-3xl text-sm leading-6 text-muted-foreground">{goal.summary}</p>
                        )}

                        <div className="flex flex-wrap gap-2 text-[11px] text-muted-foreground">
                          <span className="inline-flex items-center gap-1 rounded-full border bg-background/60 px-2.5 py-1">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            一级步骤 {goal.topLevelCount}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-full border bg-background/60 px-2.5 py-1">
                            <Clock3 className="h-3.5 w-3.5" />
                            完成 {goal.statusCounts.done}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-full border bg-background/60 px-2.5 py-1">
                            <ArrowRight className="h-3.5 w-3.5" />
                            查看目标详情
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 lg:justify-end">
                        <Button asChild variant="secondary" size="sm" className="min-w-[104px]">
                          <Link href={`/projects/${id}/goals/${goal.id}`}>
                            <Eye className="h-4 w-4" />
                            查看详情
                          </Link>
                        </Button>
                        <DeleteGoalButton goalId={goal.id} projectId={id} />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <div className="space-y-6 xl:col-span-4">
          <Card className="border-border/60 bg-card/80 shadow-[0_12px_40px_rgba(0,0,0,0.05)] backdrop-blur">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">状态分布</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {(["backlog", "todo", "doing", "review", "done"] as const).map((status) => {
                const count = allTasks.filter((task) => task.status === status).length;
                return (
                  <div key={status} className="flex items-center justify-between rounded-xl border bg-background/60 px-3 py-2.5 text-sm">
                    <span className="text-muted-foreground">{statusLabel(status)}</span>
                    <Badge variant="secondary" className="rounded-full px-2.5 py-1 text-xs">
                      {count}
                    </Badge>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

interface GoalDecomposeRunOutput {
  title?: string;
  summary?: string;
  taskDescription?: string;
  tasks?: Array<{ title?: string }>;
  executionSteps?: Array<{ title?: string; detail?: string }>;
  stepGraphMermaid?: string;
  stepGraphNodeColors?: Record<string, string>;
}

export type GoalGroup = {
  id: string;
  title: string;
  summary: string;
  description: string;
  taskDescription: string;
  generatedTaskTitles: string[];
  executionSteps: Array<{ title: string; detail: string }>;
  stepGraphMermaid: string;
  stepGraphNodeColors: Record<string, string>;
  byParent: Map<string | null, Task[]>;
  topLevelTasks: Task[];
  totalTasks: number;
  topLevelCount: number;
  statusCounts: Record<Task["status"], number>;
  canRerun: boolean;
};

export function groupTasksByGoal(
  tasks: Task[],
  recentRuns: Array<{ id: string; input: string | null; output: string | null; kind: string; status: string; createdAt: Date }>
): GoalGroup[] {
  const goalMap = new Map<string, Task[]>();
  for (const task of tasks) {
    const goalId = task.createdFromAnalysisId || "legacy";
    const list = goalMap.get(goalId) ?? [];
    list.push(task);
    goalMap.set(goalId, list);
  }

  const runMap = new Map(recentRuns.filter((run) => run.kind === "decompose_tasks").map((run) => [run.id, run]));

  return Array.from(goalMap.entries())
    .map(([goalId, goalTasks]) => {
      const byParent = new Map<string | null, Task[]>();
      for (const task of goalTasks) {
        const key = task.parentId ?? null;
        const list = byParent.get(key) ?? [];
        list.push(task);
        byParent.set(key, list);
      }
      const topLevelTasks = byParent.get(null) ?? [];
      const run = runMap.get(goalId);
      const output = run?.output ? safeParseGoalDecomposeOutput(run.output) : null;
      const isManual = goalId === "legacy";
      const statusCounts: Record<Task["status"], number> = {
        backlog: 0,
        todo: 0,
        doing: 0,
        review: 0,
        done: 0,
      };
      for (const task of goalTasks) statusCounts[task.status] += 1;

      return {
        id: goalId,
        title: isManual ? "历史手动任务" : resolveGoalTitleFromDecomposeOutput(output),
        summary: output?.summary ?? "",
        description: output?.taskDescription ?? "",
        taskDescription: output?.taskDescription ?? "",
        generatedTaskTitles: output?.generatedTaskTitles ?? [],
        executionSteps: output?.executionSteps ?? [],
        stepGraphMermaid: output?.stepGraphMermaid ?? "",
        stepGraphNodeColors: output?.stepGraphNodeColors ?? {},
        byParent,
        topLevelTasks,
        totalTasks: goalTasks.length,
        topLevelCount: topLevelTasks.length,
        statusCounts,
        canRerun: !isManual,
      };
    })
    .sort((a, b) => (a.id < b.id ? 1 : -1));
}

export function safeParseGoalDecomposeOutput(raw: string): {
  title: string;
  summary: string;
  taskDescription: string;
  generatedTaskTitles: string[];
  executionSteps: Array<{ title: string; detail: string }>;
  stepGraphMermaid: string;
  stepGraphNodeColors: Record<string, string>;
} | null {
  try {
    const parsed = JSON.parse(raw) as GoalDecomposeRunOutput;
    const generatedTaskTitles = Array.isArray(parsed.tasks)
      ? parsed.tasks.map((task) => String(task?.title ?? "").trim()).filter(Boolean)
      : [];
    const executionSteps = Array.isArray(parsed.executionSteps)
      ? parsed.executionSteps
          .map((step) => ({
            title: String(step?.title ?? "").trim(),
            detail: String(step?.detail ?? "").trim(),
          }))
          .filter((step) => step.title || step.detail)
      : [];
    const stepGraphNodeColors = normalizeStepNodeColors(
      parsed.stepGraphNodeColors,
      executionSteps,
      String(parsed.stepGraphMermaid ?? "")
    );

    return {
      title: String(parsed.title ?? ""),
      summary: String(parsed.summary ?? ""),
      taskDescription: String(parsed.taskDescription ?? ""),
      generatedTaskTitles,
      executionSteps,
      stepGraphMermaid: String(parsed.stepGraphMermaid ?? ""),
      stepGraphNodeColors,
    };
  } catch {
    return null;
  }
}

function resolveGoalTitleFromDecomposeOutput(output: ReturnType<typeof safeParseGoalDecomposeOutput>): string {
  const title = output?.title?.trim() ?? "";
  if (title) return title;
  return "未命名开发目标";
}

function normalizeStepNodeColors(
  colors: unknown,
  steps: Array<{ title: string; detail: string }>,
  mermaid: string
): Record<string, string> {
  if (!colors || typeof colors !== "object" || Array.isArray(colors)) return {};

  const idToLabel = parseMermaidIdToLabel(mermaid);
  const normalized: Record<string, string> = {};

  for (const [rawKey, rawColor] of Object.entries(colors as Record<string, unknown>)) {
    if (typeof rawColor !== "string") continue;
    const color = rawColor.trim();
    if (!color) continue;

    const key = String(rawKey).trim();
    if (!key) continue;

    normalized[key] = color;

    const displayLabel = idToLabel.get(key);
    if (displayLabel) normalized[displayLabel] = color;

    const stepNumMatch = key.match(/(?:步骤|第)\s*(\d+)\s*(?:步)?/);
    if (stepNumMatch) {
      const idx = Number(stepNumMatch[1]) - 1;
      if (Number.isFinite(idx) && idx >= 0 && idx < steps.length && steps[idx]?.title) {
        normalized[steps[idx].title] = color;
      }
    }
  }

  return normalized;
}

function parseMermaidIdToLabel(mermaidSrc: string): Map<string, string> {
  const map = new Map<string, string>();
  const re = /([\w一-鿿]+)\s*[\[(\[{]+([^\])\]}]+)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(mermaidSrc)) !== null) {
    const id = match[1].trim();
    const label = match[2].replace(/[(\[{)\]}]+$/g, "").trim();
    if (id && label && id !== label) map.set(id, label);
  }
  return map;
}

export function GoalTaskTree({
  task,
  byParent,
  depth,
}: {
  task: Task;
  byParent: Map<string | null, Task[]>;
  depth: number;
}) {
  const children = byParent.get(task.id) ?? [];
  return (
    <TaskRow task={task} depth={depth}>
      {children.map((child) => (
        <GoalTaskTree key={child.id} task={child} byParent={byParent} depth={depth + 1} />
      ))}
    </TaskRow>
  );
}

function statusLabel(status: string): string {
  const map: Record<string, string> = {
    backlog: "待办",
    todo: "就绪",
    doing: "进行中",
    review: "评审",
    done: "完成",
  };
  return map[status] ?? status;
}
