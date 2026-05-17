import "server-only";
import { desc, eq, and, asc } from "drizzle-orm";
import { db } from "./client";
import {
  projects,
  tasks,
  analyses,
  agentRuns,
  settings,
  commitsIndex,
  filesIndex,
  type Project,
  type Task,
} from "./schema";

// ----- projects -----
export async function getAllProjects(): Promise<Project[]> {
  return db.select().from(projects).orderBy(desc(projects.createdAt)).all();
}

export async function getProject(id: string): Promise<Project | undefined> {
  return db.select().from(projects).where(eq(projects.id, id)).get();
}

// ----- tasks -----
export async function getTasksForProject(projectId: string): Promise<Task[]> {
  return db
    .select()
    .from(tasks)
    .where(eq(tasks.projectId, projectId))
    .orderBy(asc(tasks.orderInColumn), desc(tasks.createdAt))
    .all();
}

export async function getTasksByStatus(projectId: string) {
  const rows = await getTasksForProject(projectId);
  const byStatus: Record<Task["status"], Task[]> = {
    backlog: [],
    todo: [],
    doing: [],
    review: [],
    done: [],
  };
  for (const t of rows) byStatus[t.status].push(t);
  return byStatus;
}

// ----- analyses -----
export async function getLatestAnalysis(projectId: string, type: string) {
  return db
    .select()
    .from(analyses)
    .where(and(eq(analyses.projectId, projectId), eq(analyses.type, type as never)))
    .orderBy(desc(analyses.createdAt))
    .get();
}

// ----- agent runs -----
export async function getAgentRunsForProject(projectId: string, limit = 50) {
  return db
    .select()
    .from(agentRuns)
    .where(eq(agentRuns.projectId, projectId))
    .orderBy(desc(agentRuns.createdAt))
    .limit(limit)
    .all();
}

export async function getAgentRun(id: string) {
  return db.select().from(agentRuns).where(eq(agentRuns.id, id)).get();
}

// ----- commits / files -----
export async function getRecentCommits(projectId: string, limit = 20) {
  return db
    .select()
    .from(commitsIndex)
    .where(eq(commitsIndex.projectId, projectId))
    .orderBy(desc(commitsIndex.committedAt))
    .limit(limit)
    .all();
}

export async function getFilesIndex(projectId: string) {
  return db.select().from(filesIndex).where(eq(filesIndex.projectId, projectId)).all();
}

// ----- settings -----
export async function getSetting(key: string): Promise<string | undefined> {
  const row = db.select().from(settings).where(eq(settings.key, key)).get();
  return row?.value;
}

export async function setSetting(key: string, value: string): Promise<void> {
  db.insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } })
    .run();
}

export async function getAllSettings(): Promise<Record<string, string>> {
  const rows = db.select().from(settings).all();
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}
