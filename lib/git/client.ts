import "server-only";
import simpleGit, { type SimpleGit } from "simple-git";
import path from "node:path";
import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import { REPOS_DIR } from "../db/client";

export interface CloneOptions {
  gitUrl: string;
  projectId: string;
  /** Optional GitHub PAT / credentials inserted into URL */
  token?: string;
  /** Shallow clone depth, default 100 */
  depth?: number;
}

export interface CloneResult {
  localPath: string;
  defaultBranch: string;
}

export function getRepoPath(projectId: string): string {
  return path.join(REPOS_DIR, projectId);
}

function injectTokenIntoUrl(url: string, token: string): string {
  try {
    const u = new URL(url);
    u.username = "x-access-token";
    u.password = token;
    return u.toString();
  } catch {
    return url;
  }
}

export async function cloneRepo(opts: CloneOptions): Promise<CloneResult> {
  const target = getRepoPath(opts.projectId);
  await fs.mkdir(path.dirname(target), { recursive: true });
  if (existsSync(target)) {
    await fs.rm(target, { recursive: true, force: true });
  }
  const url = opts.token ? injectTokenIntoUrl(opts.gitUrl, opts.token) : opts.gitUrl;
  const git = simpleGit();
  await git.clone(url, target, ["--depth", String(opts.depth ?? 100), "--single-branch"]);

  const repoGit = simpleGit(target);
  const branch = (await repoGit.revparse(["--abbrev-ref", "HEAD"])).trim() || "main";
  return { localPath: target, defaultBranch: branch };
}

export async function pullRepo(projectId: string): Promise<void> {
  const target = getRepoPath(projectId);
  if (!existsSync(target)) throw new Error(`repo ${projectId} not cloned yet`);
  const git = simpleGit(target);
  await git.pull();
}

export interface GitLogEntry {
  sha: string;
  author: string;
  email: string;
  message: string;
  committedAt: Date;
  filesChanged: string[];
}

export interface CommitDiffSnippet {
  sha: string;
  filesChanged: string[];
  diff: string;
}

export async function readGitLog(projectId: string, limit = 50): Promise<GitLogEntry[]> {
  const target = getRepoPath(projectId);
  const git = simpleGit(target);
  const log = await git.log({
    maxCount: limit,
    format: {
      sha: "%H",
      author: "%an",
      email: "%ae",
      message: "%s",
      committedAt: "%aI",
    },
  });
  const entries: GitLogEntry[] = [];
  for (const commit of log.all) {
    const diff = await git.show([commit.sha, "--name-only", "--format="]);
    const files = diff.split("\n").map((s) => s.trim()).filter(Boolean);
    entries.push({
      sha: commit.sha,
      author: commit.author,
      email: commit.email,
      message: commit.message,
      committedAt: new Date(commit.committedAt),
      filesChanged: files,
    });
  }
  return entries;
}

export async function readCommitDiffSnippets(
  projectId: string,
  shas: string[],
  maxCharsPerCommit = 8_000
): Promise<CommitDiffSnippet[]> {
  const target = getRepoPath(projectId);
  const git = simpleGit(target);
  const results: CommitDiffSnippet[] = [];

  for (const sha of shas) {
    const raw = await git.show([
      sha,
      "--no-color",
      "--unified=3",
      "--format=",
      "--patch",
    ]);

    const filesChanged = Array.from(
      new Set(
        raw
          .split("\n")
          .map((line) => line.match(/^diff --git a\/(.+?) b\/(.+)$/))
          .filter(Boolean)
          .map((m) => (m ? m[2] : ""))
          .filter(Boolean)
      )
    );

    const compact = raw
      .replace(/\n{3,}/g, "\n\n")
      .slice(0, maxCharsPerCommit)
      .trim();

    results.push({
      sha,
      filesChanged,
      diff: compact,
    });
  }

  return results;
}

const IGNORE_DIRS = new Set([
  "node_modules", ".git", "dist", "build", ".next", "target", "vendor",
  "__pycache__", ".venv", "venv", ".cache", ".turbo", "out", "coverage",
]);

export interface FileIndexEntry {
  path: string;
  language: string | null;
  lines: number;
}

export interface LanguageStat {
  language: string;
  fileCount: number;
  bytes: number;
  lines: number;
  type: "programming" | "data" | "markup" | "prose";
  color?: string;
}

export interface WalkResult {
  files: FileIndexEntry[];
  languages: LanguageStat[];
  totalFiles: number;
}

type LinguistAnalyzeResult = {
  files: { results: Record<string, string | null> };
  languages: {
    results: Record<
      string,
      {
        bytes: number;
        lines: { code: number };
        type: "programming" | "data" | "markup" | "prose";
        color?: string;
      }
    >;
  };
};

type LinguistAnalyzeFn = (
  input: string | string[],
  opts?: Record<string, unknown>
) => Promise<LinguistAnalyzeResult>;

let cachedLinguist: LinguistAnalyzeFn | null = null;

function resolveLinguist(): LinguistAnalyzeFn {
  if (cachedLinguist) return cachedLinguist;
  // 运行时 require，避免 Next 打包后把 linguist-js 的 __dirname 变成虚拟路径。
  // 这会直接从真实 node_modules 加载，确保 ext/languages.yml 可读。
  const req = eval("require") as NodeRequire;
  const mod = req("linguist-js") as unknown;
  const candidate = (
    mod as { default?: unknown }
  ).default ?? mod;
  if (typeof candidate !== "function") {
    throw new Error("linguist-js 未导出可调用函数");
  }
  cachedLinguist = candidate as LinguistAnalyzeFn;
  return cachedLinguist;
}

const EXT_LANGUAGE: Record<
  string,
  { language: string; type: LanguageStat["type"] }
> = {
  ".ts": { language: "TypeScript", type: "programming" },
  ".tsx": { language: "TypeScript", type: "programming" },
  ".js": { language: "JavaScript", type: "programming" },
  ".jsx": { language: "JavaScript", type: "programming" },
  ".mjs": { language: "JavaScript", type: "programming" },
  ".cjs": { language: "JavaScript", type: "programming" },
  ".py": { language: "Python", type: "programming" },
  ".go": { language: "Go", type: "programming" },
  ".rs": { language: "Rust", type: "programming" },
  ".java": { language: "Java", type: "programming" },
  ".kt": { language: "Kotlin", type: "programming" },
  ".swift": { language: "Swift", type: "programming" },
  ".rb": { language: "Ruby", type: "programming" },
  ".php": { language: "PHP", type: "programming" },
  ".cs": { language: "C#", type: "programming" },
  ".cpp": { language: "C++", type: "programming" },
  ".cc": { language: "C++", type: "programming" },
  ".c": { language: "C", type: "programming" },
  ".h": { language: "C/C++ Header", type: "programming" },
  ".json": { language: "JSON", type: "data" },
  ".yml": { language: "YAML", type: "data" },
  ".yaml": { language: "YAML", type: "data" },
  ".toml": { language: "TOML", type: "data" },
  ".xml": { language: "XML", type: "markup" },
  ".html": { language: "HTML", type: "markup" },
  ".css": { language: "CSS", type: "markup" },
  ".scss": { language: "SCSS", type: "markup" },
  ".md": { language: "Markdown", type: "prose" },
};

async function fallbackWalkAndIndex(root: string): Promise<WalkResult> {
  const files: FileIndexEntry[] = [];
  const stats = new Map<string, LanguageStat>();

  async function walk(dir: string): Promise<void> {
    const items = await fs.readdir(dir, { withFileTypes: true });
    for (const item of items) {
      if (IGNORE_DIRS.has(item.name)) continue;
      const full = path.join(dir, item.name);
      if (item.isDirectory()) {
        await walk(full);
        continue;
      }
      if (!item.isFile()) continue;

      const rel = path.relative(root, full).split(path.sep).join("/");
      const ext = path.extname(item.name).toLowerCase();
      const mapped = EXT_LANGUAGE[ext];
      const language = mapped?.language ?? null;
      const size = (await fs.stat(full)).size;

      files.push({ path: rel, language, lines: 0 });

      if (!language) continue;
      const current = stats.get(language) ?? {
        language,
        fileCount: 0,
        bytes: 0,
        lines: 0,
        type: mapped.type,
      };
      current.fileCount += 1;
      current.bytes += size;
      stats.set(language, current);
    }
  }

  await walk(root);
  return {
    files,
    languages: [...stats.values()].sort((a, b) => b.bytes - a.bytes),
    totalFiles: files.length,
  };
}

/**
 * 用 GitHub Linguist（JS 端口）分析仓库语言分布。
 * 自动处理：扩展名 / shebang / 文件名 / modeline / .gitattributes /
 * vendored 目录（third_party 等）/ generated 文件 / minified / 二进制。
 * 比自己维护扩展名表准确得多。
 */
export async function walkAndIndexFiles(projectId: string): Promise<WalkResult> {
  const root = getRepoPath(projectId);
  let result: LinguistAnalyzeResult;
  try {
    const linguist = resolveLinguist();
    result = await linguist(root, {
      offline: true,           // 用内置数据，不联网拉更新
      keepVendored: false,     // 排除 vendor/
      keepBinary: false,       // 排除二进制
      calculateLines: true,    // 统计代码行（不含空行/注释）
      relativePaths: true,     // 结果路径相对 root（统一用 /）
      checkIgnored: true,      // 尊重 .gitignore
      checkAttributes: true,   // 尊重 .gitattributes
      checkHeuristics: true,   // 同扩展名歧义时看内容（.h → C/C++）
      checkShebang: true,      // 无扩展名脚本读 #! 行
      checkModeline: true,     // 读 vim/emacs modeline
    });
  } catch (err) {
    // 某些打包运行时会把 linguist-js 内部路径映射到虚拟目录（如 C:\ROOT），
    // 导致 ext/languages.yml 读取失败。降级到内置扫描，保证分析流程可继续。
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.includes("languages.yml") && !msg.includes("linguist-js")) {
      throw err;
    }
    return fallbackWalkAndIndex(root);
  }

  // linguist 只按语言聚合；我们按需补文件数
  const fileCountByLang = new Map<string, number>();
  const files: FileIndexEntry[] = [];
  for (const [filePath, lang] of Object.entries(result.files.results)) {
    files.push({ path: filePath, language: lang, lines: 0 });
    if (lang) {
      fileCountByLang.set(lang, (fileCountByLang.get(lang) ?? 0) + 1);
    }
  }

  const languages: LanguageStat[] = Object.entries(result.languages.results)
    .map(([language, info]) => ({
      language,
      fileCount: fileCountByLang.get(language) ?? 0,
      bytes: info.bytes,
      lines: info.lines.code,
      type: info.type,
      color: info.color,
    }))
    .sort((a, b) => b.bytes - a.bytes);

  return { files, languages, totalFiles: files.length };
}

export async function readFileFromRepo(projectId: string, relPath: string, maxBytes = 200_000): Promise<string> {
  const root = getRepoPath(projectId);
  const full = path.resolve(root, relPath);
  if (!full.startsWith(path.resolve(root))) {
    throw new Error("path traversal rejected");
  }
  const buf = await fs.readFile(full);
  return buf.subarray(0, maxBytes).toString("utf8");
}

export async function listFilesInRepo(
  projectId: string,
  subdir: string = ".",
  pattern?: string
): Promise<string[]> {
  const root = getRepoPath(projectId);
  const full = path.resolve(root, subdir);
  if (!full.startsWith(path.resolve(root))) {
    throw new Error("path traversal rejected");
  }
  const results: string[] = [];
  const rx = pattern ? new RegExp(pattern) : null;
  async function walk(dir: string): Promise<void> {
    const items = await fs.readdir(dir, { withFileTypes: true });
    for (const item of items) {
      if (IGNORE_DIRS.has(item.name)) continue;
      const f = path.join(dir, item.name);
      const rel = path.relative(root, f).split(path.sep).join("/");
      if (item.isDirectory()) {
        await walk(f);
      } else if (item.isFile()) {
        if (!rx || rx.test(rel)) results.push(rel);
      }
    }
  }
  await walk(full);
  return results.slice(0, 500);
}
