import "server-only";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { desc, eq } from "drizzle-orm";
import { db } from "../db/client";
import { agentRuns, jobQueue } from "../db/schema";

/** In-process pub/sub for streaming agent run progress to SSE clients. */
class ProgressBus extends EventEmitter {
  publish(runId: string, event: unknown) {
    this.emit(`run:${runId}`, event);
    this.emit("any", { runId, event });
  }
  subscribe(runId: string, listener: (event: unknown) => void): () => void {
    const key = `run:${runId}`;
    this.on(key, listener);
    return () => this.off(key, listener);
  }
}

declare global {
  // eslint-disable-next-line no-var
  var __codeforgeBus: ProgressBus | undefined;
}

export const progressBus = globalThis.__codeforgeBus ?? (globalThis.__codeforgeBus = new ProgressBus());
progressBus.setMaxListeners(100);

// ----- Job types -----
export type JobKind =
  | "analyze_project"
  | "decompose_tasks"
  | "sync_commits";

export interface JobPayload {
  analyze_project: { projectId: string; runId: string };
  decompose_tasks: { projectId: string; goal: string; runId: string };
  sync_commits: { projectId: string };
}

export function enqueue<K extends JobKind>(kind: K, payload: JobPayload[K]): string {
  const id = randomUUID();
  db.insert(jobQueue)
    .values({
      id,
      kind,
      payload: JSON.stringify(payload),
      status: "pending",
    })
    .run();
  return id;
}

export function createAgentRun(params: {
  projectId?: string;
  taskId?: string;
  kind: string;
  input?: unknown;
}): string {
  const id = randomUUID();
  db.insert(agentRuns)
    .values({
      id,
      projectId: params.projectId,
      taskId: params.taskId,
      kind: params.kind,
      status: "pending",
      input: params.input ? JSON.stringify(params.input) : null,
    })
    .run();
  return id;
}

export function updateAgentRun(
  id: string,
  patch: Partial<{
    status: "pending" | "running" | "done" | "failed" | "cancelled";
    output: unknown;
    tokenUsage: number;
    costUsdCents: number;
    error: string;
    startedAt: Date;
    finishedAt: Date;
  }>
) {
  const values: Record<string, unknown> = {};
  if (patch.status) values.status = patch.status;
  if (patch.output !== undefined) values.output = JSON.stringify(patch.output);
  if (patch.tokenUsage !== undefined) values.tokenUsage = patch.tokenUsage;
  if (patch.costUsdCents !== undefined) values.costUsdCents = patch.costUsdCents;
  if (patch.error !== undefined) values.error = patch.error;
  if (patch.startedAt) values.startedAt = patch.startedAt;
  if (patch.finishedAt) values.finishedAt = patch.finishedAt;
  db.update(agentRuns).set(values).where(eq(agentRuns.id, id)).run();
}

export function appendAgentRunLog(runId: string, entry: unknown) {
  const row = db.select().from(agentRuns).where(eq(agentRuns.id, runId)).get();
  if (!row) return;
  const logs = row.logsJson ? (JSON.parse(row.logsJson) as unknown[]) : [];
  const withTs = { ts: Date.now(), ...(entry as object) };
  logs.push(withTs);
  // 限制日志体积（只保留最后 500 条）
  const trimmed = logs.slice(-500);
  db.update(agentRuns)
    .set({ logsJson: JSON.stringify(trimmed) })
    .where(eq(agentRuns.id, runId))
    .run();
  progressBus.publish(runId, withTs);
}

export function claimNextJob() {
  const row = db
    .select()
    .from(jobQueue)
    .where(eq(jobQueue.status, "pending"))
    .orderBy(desc(jobQueue.createdAt))
    .limit(1)
    .get();
  if (!row) return null;
  const result = db
    .update(jobQueue)
    .set({ status: "running", startedAt: new Date(), attempts: row.attempts + 1 })
    .where(eq(jobQueue.id, row.id))
    .returning()
    .get();
  return result;
}

export function completeJob(id: string, error?: string) {
  db.update(jobQueue)
    .set({
      status: error ? "failed" : "done",
      finishedAt: new Date(),
      lastError: error,
    })
    .where(eq(jobQueue.id, id))
    .run();
}
