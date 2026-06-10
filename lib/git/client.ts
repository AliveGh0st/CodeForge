import "server-only";
import simpleGit, { type SimpleGit } from "simple-git";
import path from "node:path";
import fs from "node:fs/promises";
import { existsSync, statSync } from "node:fs";
import { pathToFileURL, fileURLToPath } from "node:url";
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

/** 远程 HTTPS URL 之外的输入(盘符路径、file:// 等)按本地仓库处理 */
export function isRemoteGitUrl(input: string): boolean {
  return /^https?:\/\//i.test(input.trim());
}

/** 把 file:// URL 还原为本地文件系统路径;非 file:// 原样返回 */
export function normalizeLocalRepoInput(input: string): string {
  const trimmed = input.trim();
  if (/^file:\/\//i.test(trimmed)) {
    try {
      return fileURLToPath(trimmed);
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

export type LocalRepoCheck =
  | { ok: true; absPath: string }
  | { ok: false; error: string };

/** 校验本地路径是一个可接入的 git 仓库 */
export function validateLocalRepo(input: string): LocalRepoCheck {
  const raw = normalizeLocalRepoInput(input);
  const absPath = path.resolve(raw);
  if (!existsSync(absPath)) {
    return { ok: false, error: `路径不存在：${absPath}` };
  }
  let st;
  try {
    st = statSync(absPath);
  } catch {
    return { ok: false, error: `无法访问路径：${absPath}` };
  }
  if (!st.isDirectory()) {
    return { ok: false, error: `路径不是目录：${absPath}` };
  }
  if (!existsSync(path.join(absPath, ".git"))) {
    return {
      ok: false,
      error: `该目录不是 git 仓库（缺少 .git）：${absPath}`,
    };
  }
  return { ok: true, absPath };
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

  let url: string;
  if (isRemoteGitUrl(opts.gitUrl)) {
    url = opts.token ? injectTokenIntoUrl(opts.gitUrl, opts.token) : opts.gitUrl;
  } else {
    // 本地仓库：转成 file:// URL 再 clone。
    // git 对裸本地路径走 local transport，会忽略 --depth（浅 clone 不生效）；
    // file:// 强制普通 transport，行为与远程一致。不注入 PAT。
    const check = validateLocalRepo(opts.gitUrl);
    if (!check.ok) throw new Error(check.error);
    url = pathToFileURL(check.absPath).toString();
  }

  const git = simpleGit();
  const cloneArgs = ["--depth", String(opts.depth ?? 100), "--single-branch"];
  // Windows 默认 260 字符路径上限：深层嵌套的仓库(如内嵌 FreeRTOS 源码)
  // 加上 .codeforge/repos/<uuid>/ 前缀后会超限,checkout 报 "Filename too long"。
  // clone -c 会把配置写入新仓库,clone 期间和后续 pull 都生效。
  if (process.platform === "win32") {
    cloneArgs.unshift("-c", "core.longpaths=true");
  }
  await git.clone(url, target, cloneArgs);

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

/** linguist-js 逐文件读内容做启发式分析，超过这个规模直接走快速扫描 */
const LINGUIST_MAX_FILES = 4_000;
const LINGUIST_TIMEOUT_MS = 90_000;

/** 快速统计文件数，到 cap 即停，用于决定是否值得跑 linguist */
async function countFilesUpTo(root: string, cap: number): Promise<number> {
  let count = 0;
  async function walk(dir: string): Promise<void> {
    if (count > cap) return;
    let items;
    try {
      items = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const item of items) {
      if (count > cap) return;
      if (IGNORE_DIRS.has(item.name)) continue;
      const full = path.join(dir, item.name);
      if (item.isDirectory()) {
        await walk(full);
      } else if (item.isFile()) {
        count++;
      }
    }
  }
  await walk(root);
  return count;
}

/**
 * 用 GitHub Linguist（JS 端口）分析仓库语言分布。
 * 自动处理：扩展名 / shebang / 文件名 / modeline / .gitattributes /
 * vendored 目录（third_party 等）/ generated 文件 / minified / 二进制。
 * 比自己维护扩展名表准确得多。
 *
 * 大仓库（> LINGUIST_MAX_FILES 个文件）或超时/出错时降级为扩展名快速扫描：
 * linguist 在数千文件的仓库上会阻塞事件循环数分钟，整个应用（含日志流）失去响应。
 */
export async function walkAndIndexFiles(projectId: string): Promise<WalkResult> {
  const root = getRepoPath(projectId);

  const approxCount = await countFilesUpTo(root, LINGUIST_MAX_FILES);
  if (approxCount > LINGUIST_MAX_FILES) {
    return fallbackWalkAndIndex(root);
  }

  let result: LinguistAnalyzeResult;
  let timer: NodeJS.Timeout | undefined;
  try {
    const linguist = resolveLinguist();
    const analysis = linguist(root, {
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
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error("linguist 分析超时")),
        LINGUIST_TIMEOUT_MS
      );
    });
    result = await Promise.race([analysis, timeout]);
  } catch {
    // 超时、打包运行时把 linguist 内部路径映射到虚拟目录（languages.yml 读不到）、
    // 长路径等任何失败：降级到内置扫描，保证分析流程可继续。
    return fallbackWalkAndIndex(root);
  } finally {
    if (timer) clearTimeout(timer);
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
