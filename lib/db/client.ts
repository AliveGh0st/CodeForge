import "server-only";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import path from "node:path";
import fs from "node:fs";
import * as schema from "./schema";

const dataDir = process.env.CODEFORGE_DATA_DIR ?? ".codeforge";
const absoluteDataDir = path.isAbsolute(dataDir) ? dataDir : path.join(process.cwd(), dataDir);

fs.mkdirSync(absoluteDataDir, { recursive: true });
fs.mkdirSync(path.join(absoluteDataDir, "repos"), { recursive: true });

const dbPath = path.join(absoluteDataDir, "codeforge.db");

// Drizzle in Next.js dev needs singleton across hot reloads
declare global {
  // eslint-disable-next-line no-var
  var __codeforgeDb: ReturnType<typeof createDb> | undefined;
}

function createDb() {
  const sqlite = new Database(dbPath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  const db = drizzle(sqlite, { schema });

  const migrationsFolder = path.join(process.cwd(), "lib", "db", "migrations");
  if (fs.existsSync(migrationsFolder)) {
    try {
      migrate(db, { migrationsFolder });
    } catch (err) {
      console.error("[db] migration failed:", err);
    }
  }
  return { db, sqlite };
}

export const { db, sqlite } = globalThis.__codeforgeDb ?? (globalThis.__codeforgeDb = createDb());

export const DATA_DIR = absoluteDataDir;
export const REPOS_DIR = path.join(absoluteDataDir, "repos");
