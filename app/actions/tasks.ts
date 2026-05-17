"use server";

import { revalidatePath } from "next/cache";
import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { tasks, agentRuns, type Task } from "@/lib/db/schema";
import { createAgentRun, enqueue } from "@/lib/jobs/queue";

export async function createTask(input: {
  projectId: string;
  title: string;
  description?: string;
  priority?: Task["priority"];
  status?: Task["status"];
}) {
  if (!input.title.trim()) return { ok: false, error: "请输入任务标题" };
  const id = randomUUID();
  db.insert(tasks)
    .values({
      id,
      projectId: input.projectId,
      title: input.title,
      description: input.description ?? null,
      priority: input.priority ?? "medium",
      status: input.status ?? "backlog",
      orderInColumn: 0,
    })
    .run();
  revalidatePath(`/projects/${input.projectId}/tasks`);
  revalidatePath(`/projects/${input.projectId}/goals`);
  revalidatePath(`/projects/${input.projectId}/kanban`);
  return { ok: true, id };
}

export async function updateTaskStatus(taskId: string, status: Task["status"]) {
  const row = db.select().from(tasks).where(eq(tasks.id, taskId)).get();
  if (!row) return { ok: false, error: "任务不存在" };
  db.update(tasks)
    .set({ status, updatedAt: new Date() })
    .where(eq(tasks.id, taskId))
    .run();
  revalidatePath(`/projects/${row.projectId}/kanban`);
  revalidatePath(`/projects/${row.projectId}/tasks`);
  revalidatePath(`/projects/${row.projectId}/goals`);
  return { ok: true };
}

export async function reorderTasks(input: {
  projectId: string;
  status: Task["status"];
  orderedIds: string[];
}) {
  db.transaction((tx) => {
    input.orderedIds.forEach((id, idx) => {
      tx.update(tasks)
        .set({ status: input.status, orderInColumn: idx, updatedAt: new Date() })
        .where(and(eq(tasks.id, id), eq(tasks.projectId, input.projectId)))
        .run();
    });
  });
  revalidatePath(`/projects/${input.projectId}/kanban`);
  return { ok: true };
}

export async function deleteTask(taskId: string) {
  const row = db.select().from(tasks).where(eq(tasks.id, taskId)).get();
  if (!row) return { ok: false, error: "任务不存在" };
  db.delete(tasks).where(eq(tasks.id, taskId)).run();
  revalidatePath(`/projects/${row.projectId}/tasks`);
  revalidatePath(`/projects/${row.projectId}/goals`);
  revalidatePath(`/projects/${row.projectId}/kanban`);
  return { ok: true };
}

export async function deleteAllTasks(projectId: string) {
  try {
    db.delete(tasks).where(eq(tasks.projectId, projectId)).run();
    revalidatePath(`/projects/${projectId}/tasks`);
    revalidatePath(`/projects/${projectId}/goals`);
    revalidatePath(`/projects/${projectId}/kanban`);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "删除全部任务失败" };
  }
}

export async function deleteGoal(goalId: string, projectId?: string) {
  if (goalId === "legacy") {
    if (!projectId) return { ok: false, error: "缺少项目 ID" };

    db.delete(tasks)
      .where(and(eq(tasks.projectId, projectId), isNull(tasks.createdFromAnalysisId)))
      .run();
    revalidatePath(`/projects/${projectId}`, "layout");
    return { ok: true };
  }

  const goalRun = db.select().from(agentRuns).where(eq(agentRuns.id, goalId)).get();
  if (!goalRun?.projectId) return { ok: false, error: "开发目标不存在" };

  db.delete(tasks).where(eq(tasks.createdFromAnalysisId, goalId)).run();
  revalidatePath(`/projects/${goalRun.projectId}`, "layout");
  return { ok: true };
}

export async function retriggerGoal(goalId: string) {
  const goalRun = db.select().from(agentRuns).where(eq(agentRuns.id, goalId)).get();
  if (!goalRun?.projectId) return { ok: false, error: "开发目标不存在" };
  if (!goalRun.input) return { ok: false, error: "找不到目标输入，无法重新拆解" };

  let goal = "";
  try {
    const input = JSON.parse(goalRun.input) as { goal?: string };
    goal = String(input.goal ?? "").trim();
  } catch {
    goal = "";
  }

  if (!goal) return { ok: false, error: "找不到目标输入，无法重新拆解" };

  db.delete(tasks).where(eq(tasks.createdFromAnalysisId, goalId)).run();

  const runId = createAgentRun({ projectId: goalRun.projectId, kind: "decompose_tasks", input: { goal } });
  enqueue("decompose_tasks", { projectId: goalRun.projectId, goal, runId });
  revalidatePath(`/projects/${goalRun.projectId}/goals`);
  revalidatePath(`/projects/${goalRun.projectId}/tasks`);
  return { ok: true, runId };
}

export async function deleteTaskBatch(batchId: string, projectId?: string) {
  return deleteGoal(batchId, projectId);
}

export async function retriggerTaskBatch(batchId: string) {
  return retriggerGoal(batchId);
}

export async function updateTask(taskId: string, patch: Partial<Pick<Task, "title" | "description" | "priority" | "estimateHours" | "dueDate">>) {
  const row = db.select().from(tasks).where(eq(tasks.id, taskId)).get();
  if (!row) return { ok: false, error: "任务不存在" };
  db.update(tasks)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(tasks.id, taskId))
    .run();
  revalidatePath(`/projects/${row.projectId}/tasks`);
  revalidatePath(`/projects/${row.projectId}/goals`);
  revalidatePath(`/projects/${row.projectId}/kanban`);
  return { ok: true };
}
