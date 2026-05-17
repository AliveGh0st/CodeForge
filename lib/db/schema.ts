import { sqliteTable, text, integer, index, primaryKey } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

// ----- helpers -----
const id = () => text("id").primaryKey().notNull();
const ts = (name: string) =>
  integer(name, { mode: "timestamp_ms" }).default(sql`(unixepoch() * 1000)`).notNull();
const tsNullable = (name: string) => integer(name, { mode: "timestamp_ms" });

// ----- users (single local user for MVP; ownerId 字段预留多用户) -----
export const users = sqliteTable("users", {
  id: id(),
  email: text("email"),
  name: text("name").notNull(),
  createdAt: ts("created_at"),
});

// ----- projects -----
export const projects = sqliteTable(
  "projects",
  {
    id: id(),
    ownerId: text("owner_id").notNull().default("local-user"),
    name: text("name").notNull(),
    description: text("description"),
    gitUrl: text("git_url").notNull(),
    localPath: text("local_path").notNull(),
    defaultBranch: text("default_branch").default("main"),
    provider: text("provider"), // 'github' | 'gitlab' | 'other'
    encryptedToken: text("encrypted_token"),
    lastSyncedAt: tsNullable("last_synced_at"),
    createdAt: ts("created_at"),
    updatedAt: ts("updated_at"),
  },
  (t) => ({
    ownerIdx: index("projects_owner_idx").on(t.ownerId),
  })
);

// ----- analyses (codebase overview / architecture / deps / health) -----
export const analyses = sqliteTable(
  "analyses",
  {
    id: id(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    type: text("type", { enum: ["overview", "architecture", "deps", "health"] }).notNull(),
    status: text("status", { enum: ["pending", "running", "done", "failed"] })
      .notNull()
      .default("pending"),
    resultJson: text("result_json"),
    tokenUsage: integer("token_usage").default(0),
    costUsd: integer("cost_usd_cents").default(0), // 存储美分避免浮点
    error: text("error"),
    startedAt: tsNullable("started_at"),
    finishedAt: tsNullable("finished_at"),
    createdAt: ts("created_at"),
  },
  (t) => ({
    projectIdx: index("analyses_project_idx").on(t.projectId, t.type),
  })
);

// ----- tasks -----
export const tasks = sqliteTable(
  "tasks",
  {
    id: id(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    parentId: text("parent_id"),
    title: text("title").notNull(),
    description: text("description"),
    status: text("status", {
      enum: ["backlog", "todo", "doing", "review", "done"],
    })
      .notNull()
      .default("backlog"),
    priority: text("priority", {
      enum: ["low", "medium", "high", "urgent"],
    })
      .notNull()
      .default("medium"),
    assigneeId: text("assignee_id"),
    dueDate: tsNullable("due_date"),
    estimateHours: integer("estimate_hours"),
    actualHours: integer("actual_hours"),
    labelsJson: text("labels_json").default("[]"), // JSON array of label ids
    createdFromAnalysisId: text("created_from_analysis_id"),
    orderInColumn: integer("order_in_column").notNull().default(0),
    createdAt: ts("created_at"),
    updatedAt: ts("updated_at"),
  },
  (t) => ({
    projectIdx: index("tasks_project_idx").on(t.projectId, t.status, t.orderInColumn),
    parentIdx: index("tasks_parent_idx").on(t.parentId),
  })
);

// ----- task dependencies -----
export const taskDeps = sqliteTable(
  "task_deps",
  {
    taskId: text("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    dependsOnTaskId: text("depends_on_task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    type: text("type", { enum: ["blocks", "related"] }).notNull().default("blocks"),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.taskId, t.dependsOnTaskId] }),
  })
);

// ----- milestones -----
export const milestones = sqliteTable("milestones", {
  id: id(),
  projectId: text("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description"),
  dueDate: tsNullable("due_date"),
  createdAt: ts("created_at"),
});

// ----- labels -----
export const labels = sqliteTable("labels", {
  id: id(),
  projectId: text("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  color: text("color").notNull().default("#71717a"),
});

// ----- comments -----
export const comments = sqliteTable(
  "comments",
  {
    id: id(),
    taskId: text("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    authorId: text("author_id").notNull().default("local-user"),
    body: text("body").notNull(),
    createdAt: ts("created_at"),
  },
  (t) => ({
    taskIdx: index("comments_task_idx").on(t.taskId, t.createdAt),
  })
);

// ----- commits_index -----
export const commitsIndex = sqliteTable(
  "commits_index",
  {
    id: id(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    sha: text("sha").notNull(),
    author: text("author").notNull(),
    email: text("email"),
    message: text("message").notNull(),
    committedAt: integer("committed_at", { mode: "timestamp_ms" }).notNull(),
    filesChangedJson: text("files_changed_json").default("[]"),
  },
  (t) => ({
    projectIdx: index("commits_project_idx").on(t.projectId, t.committedAt),
    shaIdx: index("commits_sha_idx").on(t.projectId, t.sha),
  })
);

// ----- files_index -----
export const filesIndex = sqliteTable(
  "files_index",
  {
    id: id(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    path: text("path").notNull(),
    language: text("language"),
    lines: integer("lines").default(0),
    lastCommitSha: text("last_commit_sha"),
  },
  (t) => ({
    projectIdx: index("files_project_idx").on(t.projectId, t.path),
  })
);

// ----- agent_runs -----
export const agentRuns = sqliteTable(
  "agent_runs",
  {
    id: id(),
    projectId: text("project_id").references(() => projects.id, { onDelete: "cascade" }),
    taskId: text("task_id").references(() => tasks.id, { onDelete: "set null" }),
    kind: text("kind").notNull(), // 'analyze' | 'decompose' | 'review' | ...
    status: text("status", {
      enum: ["pending", "running", "done", "failed", "cancelled"],
    })
      .notNull()
      .default("pending"),
    input: text("input_json"),
    output: text("output_json"),
    tokenUsage: integer("token_usage").default(0),
    costUsdCents: integer("cost_usd_cents").default(0),
    logsJson: text("logs_json").default("[]"),
    error: text("error"),
    startedAt: tsNullable("started_at"),
    finishedAt: tsNullable("finished_at"),
    createdAt: ts("created_at"),
  },
  (t) => ({
    projectIdx: index("agent_runs_project_idx").on(t.projectId, t.createdAt),
    statusIdx: index("agent_runs_status_idx").on(t.status),
  })
);

// ----- job_queue -----
export const jobQueue = sqliteTable(
  "job_queue",
  {
    id: id(),
    kind: text("kind").notNull(), // 'analyze_project' | 'decompose_tasks' | ...
    payload: text("payload_json").notNull(),
    status: text("status", {
      enum: ["pending", "running", "done", "failed"],
    })
      .notNull()
      .default("pending"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    runAfter: ts("run_after"),
    startedAt: tsNullable("started_at"),
    finishedAt: tsNullable("finished_at"),
    createdAt: ts("created_at"),
  },
  (t) => ({
    statusIdx: index("job_queue_status_idx").on(t.status, t.runAfter),
  })
);

// ----- settings (key/value 存储) -----
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey().notNull(),
  value: text("value").notNull(),
  updatedAt: ts("updated_at"),
});

export type Project = typeof projects.$inferSelect;
export type NewProject = typeof projects.$inferInsert;
export type Task = typeof tasks.$inferSelect;
export type NewTask = typeof tasks.$inferInsert;
export type Analysis = typeof analyses.$inferSelect;
export type AgentRun = typeof agentRuns.$inferSelect;
export type JobRow = typeof jobQueue.$inferSelect;
