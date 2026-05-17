import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import {
  getProject,
  getTasksForProject,
  getAgentRunsForProject,
  getAgentRun,
} from "@/lib/db/queries";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { AgentRunStream } from "@/components/agent/agent-run-stream";
import { ProjectComponentGraph } from "@/components/project/component-graph";
import { DeleteGoalButton } from "../delete-goal-button";
import { groupTasksByGoal, GoalTaskTree } from "../page";

export const dynamic = "force-dynamic";

export default async function GoalPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; goalId: string }>;
  searchParams: Promise<{ runId?: string }>;
}) {
  const { id, goalId } = await params;
  const { runId } = await searchParams;

  const project = await getProject(id);
  if (!project) notFound();

  const allTasks = await getTasksForProject(id);
  const recentRuns = await getAgentRunsForProject(id, 50);
  const goalGroups = groupTasksByGoal(allTasks, recentRuns);
  const goal = goalGroups.find((item) => item.id === goalId);
  if (!goal) notFound();

  const requestedRun = runId ? await getAgentRun(runId) : null;
  const displayRun =
    requestedRun && requestedRun.projectId === id
      ? requestedRun
      : recentRuns.find((run) => run.kind === "decompose_tasks" && (run.status === "running" || run.status === "pending"));

  return (
    <div className="container py-8 space-y-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            href={`/projects/${id}/goals`}
            className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" />
            返回开发目标总览
          </Link>
          <h2 className="mt-2 text-xl font-semibold tracking-tight truncate">{goal.title}</h2>
        </div>

        <DeleteGoalButton goalId={goal.id} projectId={id} />
      </div>

      {displayRun && (displayRun.status === "running" || displayRun.status === "pending") && (
        <Card className="border-primary/40">
          <CardHeader>
            <CardTitle className="text-base">拆解中...</CardTitle>
          </CardHeader>
          <CardContent>
            <AgentRunStream runId={displayRun.id} />
          </CardContent>
        </Card>
      )}

      {(goal.summary || goal.taskDescription || goal.stepGraphMermaid) && (
        <Card className="overflow-hidden">
          <CardHeader className="bg-gradient-to-r from-primary/5 via-primary/3 to-transparent pb-4">
            <CardTitle className="text-base flex items-center gap-2">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-primary/10 text-primary text-xs font-bold">AI</span>
              开发目标概览
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 pt-4">
            {goal.stepGraphMermaid && (
              <ProjectComponentGraph
                mermaid={goal.stepGraphMermaid}
                nodeColors={goal.stepGraphNodeColors}
                forceDirection="LR"
                renderMode="image"
              />
            )}
            {goal.summary && (
              <div className="rounded-lg border border-primary/15 bg-primary/[0.03] px-4 py-3">
                <p className="text-sm font-medium leading-6 text-foreground/90 whitespace-pre-line">{goal.summary}</p>
              </div>
            )}
            {goal.taskDescription && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">详细说明</p>
                <div className="rounded-lg border bg-muted/30 px-4 py-3">
                  <p className="text-sm leading-7 whitespace-pre-line text-foreground/80">{goal.taskDescription}</p>
                </div>
              </div>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              <Badge variant="secondary" className="text-xs">
                共 {goal.totalTasks} 个步骤
              </Badge>
              <Badge variant="secondary" className="text-xs">
                {goal.executionSteps.length} 个执行步骤
              </Badge>
              {goal.topLevelCount > 0 && (
                <Badge variant="secondary" className="text-xs">
                  {goal.topLevelCount} 个一级步骤
                </Badge>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">开发目标任务树</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
            <Badge variant="outline">步骤总数 {goal.totalTasks}</Badge>
            <Badge variant="outline">一级步骤 {goal.topLevelCount}</Badge>
            <Badge variant="outline">待办 {goal.statusCounts.backlog}</Badge>
            <Badge variant="outline">进行中 {goal.statusCounts.doing}</Badge>
            <Badge variant="outline">完成 {goal.statusCounts.done}</Badge>
          </div>

          {goal.topLevelTasks.length === 0 ? (
            <p className="text-sm text-muted-foreground">该开发目标暂无步骤。</p>
          ) : (
            <div className="space-y-2">
              {goal.topLevelTasks.map((task) => (
                <GoalTaskTree key={task.id} task={task} byParent={goal.byParent} depth={0} />
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
