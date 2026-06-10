import "server-only";
import path from "node:path";
import { existsSync, statSync } from "node:fs";
import { query, type Options, type SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { getSetting } from "../db/queries";
import { tryDecrypt } from "../crypto";
import { getRepoPath } from "../git/client";
import { DATA_DIR } from "../db/client";

export const DEFAULT_MODEL = "claude-sonnet-4-6";

/**
 * 定位 Claude Code 原生二进制。SDK 内部靠 `import.meta.url` + `require.resolve`
 * 去找 `@anthropic-ai/claude-agent-sdk-<platform>-<arch>/claude[.exe]`，在 Next.js
 * + Turbopack 下 `import.meta.url` 指向 bundle 产物路径，optional dep 解析会间歇失败，
 * 报 "Claude Code executable not found at .../cli.js"。
 *
 * 这里用确定路径规则自己定位，运行时只解析一次并缓存。
 */
let cachedExePath: string | null = null;
function resolveClaudeExe(): string | null {
  if (cachedExePath && existsSync(cachedExePath)) return cachedExePath;
  const binName = process.platform === "win32" ? "claude.exe" : "claude";
  const arch = process.arch; // x64 / arm64
  // Linux 有 musl/gnu 两套，两个都试
  const platformPkgs =
    process.platform === "linux"
      ? [
          `@anthropic-ai/claude-agent-sdk-linux-${arch}-musl`,
          `@anthropic-ai/claude-agent-sdk-linux-${arch}`,
        ]
      : [`@anthropic-ai/claude-agent-sdk-${process.platform}-${arch}`];
  for (const pkg of platformPkgs) {
    const p = path.join(process.cwd(), "node_modules", pkg, binName);
    if (existsSync(p)) {
      cachedExePath = p;
      return p;
    }
  }
  return null;
}

export interface AgentEvent {
  kind:
    | "system"
    | "assistant_text"
    | "tool_use"
    | "tool_result"
    | "result"
    | "error";
  content?: string;
  toolName?: string;
  toolInput?: unknown;
  toolResult?: unknown;
  tokenUsage?: number;
  costUsd?: number;
  error?: string;
}

// 配置只来自应用内设置页（SQLite），不读取环境变量。
// 本机若装有 cc-switch 等工具会全局注入 ANTHROPIC_* 环境变量，
// 环境变量回退会导致实际生效的 key / base URL 与设置页不一致。

export async function getApiKey(): Promise<string | null> {
  const encrypted = await getSetting("anthropic_api_key");
  if (encrypted) {
    const decrypted = tryDecrypt(encrypted);
    if (decrypted) return decrypted;
  }
  return null;
}

export async function getBaseUrl(): Promise<string | undefined> {
  const stored = await getSetting("anthropic_base_url");
  return stored && stored.length > 0 ? stored : undefined;
}

export async function getModel(): Promise<string> {
  const stored = await getSetting("anthropic_model");
  return stored && stored.length > 0 ? stored : DEFAULT_MODEL;
}

export async function hasApiKey(): Promise<boolean> {
  return (await getApiKey()) !== null;
}

export interface RunAgentOptions {
  prompt: string;
  systemPrompt?: string;
  projectId?: string;
  allowWrite?: boolean;
  maxTurns?: number;
  persistSession?: boolean;
  resumeSessionId?: string;
  outputFormat?: { type: "json_schema"; schema: Record<string, unknown> };
  onEvent?: (event: AgentEvent) => void | Promise<void>;
  signal?: AbortSignal;
}

export interface RunAgentResult {
  finalText: string;
  structured: unknown | null;
  tokenUsage: number;
  costUsdCents: number;
  error?: string;
  sessionId?: string;
}

function resolveAgentCwd(projectId?: string): string {
  if (!projectId) return process.cwd();

  const repoPath = getRepoPath(projectId);
  if (!existsSync(repoPath)) {
    throw new Error(`项目仓库不存在：${repoPath}`);
  }

  const st = statSync(repoPath);
  if (!st.isDirectory()) {
    throw new Error(`项目仓库路径不是目录：${repoPath}`);
  }

  return repoPath;
}

/**
 * Low-level wrapper around Claude Agent SDK query().
 * - Sets cwd to repo path if projectId given
 * - Converts SDKMessage stream into AgentEvent callback
 * - Accumulates final text and token usage
 */
export async function runAgent(opts: RunAgentOptions): Promise<RunAgentResult> {
  const apiKey = await getApiKey();
  if (!apiKey) {
    throw new Error("未配置 Anthropic API Key。请在 /settings 填入。");
  }
  const baseUrl = await getBaseUrl();
  const model = await getModel();

  const cwd = resolveAgentCwd(opts.projectId);

  const abort = new AbortController();
  if (opts.signal) opts.signal.addEventListener("abort", () => abort.abort());

  // 不写入模式：屏蔽 Edit / Write / NotebookEdit 等改动类工具
  // 使用 disallowedTools 而不是显式 tools 列表，避免中转对工具定义的序列化 bug
  const disallowedTools = opts.allowWrite
    ? undefined
    : ["Edit", "Write", "NotebookEdit"];

  const agentEnv: Record<string, string | undefined> = {
    ...process.env,
    // 明确传递项目工作目录，避免某些工具链读取到父进程目录。
    PWD: cwd,
    // 清理父进程可能泄露的 auth / 模型重定向环境变量（如 cc-switch 全局注入），
    // 只保留我们明确设置的
    ANTHROPIC_API_KEY: undefined,
    ANTHROPIC_AUTH_TOKEN: undefined,
    ANTHROPIC_BASE_URL: undefined,
    ANTHROPIC_MODEL: undefined,
    ANTHROPIC_DEFAULT_SONNET_MODEL: undefined,
    ANTHROPIC_DEFAULT_OPUS_MODEL: undefined,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: undefined,
    ANTHROPIC_SMALL_FAST_MODEL: undefined,
    CLAUDE_CODE_SUBAGENT_MODEL: undefined,
    // 隔离 claude.exe 的配置目录。默认它会读 ~/.claude/settings.json，
    // cc-switch 等工具正是往那里写 ANTHROPIC_BASE_URL / ANTHROPIC_AUTH_TOKEN，
    // 优先级高于进程环境变量，会覆盖设置页的配置。
    CLAUDE_CONFIG_DIR: path.join(DATA_DIR, "claude-config"),
    // 伪装成交互式 CLI，而不是 SDK 调用。
    // claude.exe 的 User-Agent 拼成 `claude-cli/X (external, ${CLAUDE_CODE_ENTRYPOINT ?? "cli"}...)`，
    // SDK 默认会把它设成 "sdk-ts"，导致 UA 变成 (external, sdk-ts; agent-sdk/X)。
    // 某些第三方中转（如 new-api）只识别 "cli" 分支，遇到 sdk-ts 会走到异常路径 nil panic。
    // 同时清掉 CLAUDE_AGENT_SDK_VERSION，避免 UA 里附带 agent-sdk/X 后缀。
    CLAUDE_CODE_ENTRYPOINT: "cli",
    CLAUDE_AGENT_SDK_VERSION: undefined,
  };

  // 自定义 base URL（第三方中转）→ 走 Bearer 认证（通过 ANTHROPIC_AUTH_TOKEN）
  // 官方 API → 走 x-api-key（通过 ANTHROPIC_API_KEY）
  // 这匹配 Claude Code CLI 的行为：ANTHROPIC_AUTH_TOKEN 存在时，CLI 会发 Authorization: Bearer
  if (baseUrl) {
    agentEnv.ANTHROPIC_AUTH_TOKEN = apiKey;
    agentEnv.ANTHROPIC_BASE_URL = baseUrl;
  } else {
    agentEnv.ANTHROPIC_API_KEY = apiKey;
  }

  const sdkOptions: Options = {
    abortController: abort,
    cwd,
    model,
    env: agentEnv,
    disallowedTools,
    permissionMode: "bypassPermissions",
    allowDangerouslySkipPermissions: true,
    maxTurns: opts.maxTurns ?? 30,
    persistSession: opts.persistSession ?? false,
    resume: opts.resumeSessionId,
    outputFormat: opts.outputFormat,
    // 不传 betas —— 伪装成 CLI 后，claude.exe 会根据模型名（含 [1m] 后缀）
    // 和内部规则自动计算 anthropic-beta 头，与交互式 CLI 输出的请求一致。
    // 显式传 exe 路径，避开 SDK 自身在 Turbopack 下 import.meta.url 解析失败的 race。
    ...(() => {
      const exe = resolveClaudeExe();
      return exe ? { pathToClaudeCodeExecutable: exe } : {};
    })(),
  };

  const fullPrompt = opts.systemPrompt
    ? `${opts.systemPrompt}\n\n---\n\n${opts.prompt}`
    : opts.prompt;

  let finalText = "";
  let structured: unknown | null = null;
  let tokenUsage = 0;
  let costUsd = 0;
  let errorMessage: string | undefined;
  let sessionId: string | undefined;

  try {
    const stream = query({ prompt: fullPrompt, options: sdkOptions });

    for await (const msg of stream as AsyncIterable<SDKMessage>) {
      await handleMessage(msg, opts.onEvent);
      if ((msg as { type?: string; subtype?: string; session_id?: string }).type === "system") {
        const systemMsg = msg as { subtype?: string; session_id?: string };
        if (systemMsg.subtype === "init" && typeof systemMsg.session_id === "string") {
          sessionId = systemMsg.session_id;
        }
      }
      switch ((msg as { type: string }).type) {
        case "assistant": {
          const m = msg as unknown as {
            message: { content: Array<{ type: string; text?: string }> };
          };
          for (const block of m.message?.content ?? []) {
            if (block.type === "text" && block.text) finalText += block.text;
          }
          break;
        }
        case "result": {
          const r = msg as unknown as {
            total_cost_usd?: number;
            usage?: { input_tokens?: number; output_tokens?: number };
            result?: string;
            is_error?: boolean;
            subtype?: string;
            error_message?: string;
          };
          if (typeof r.total_cost_usd === "number") costUsd += r.total_cost_usd;
          if (r.usage) {
            tokenUsage += (r.usage.input_tokens ?? 0) + (r.usage.output_tokens ?? 0);
          }
          if (r.is_error) {
            errorMessage = r.error_message ?? r.subtype ?? "unknown error";
          }
          if (r.result) {
            finalText = r.result;
            try {
              structured = JSON.parse(r.result);
            } catch {
              // not JSON — leave structured null
            }
          }
          break;
        }
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    errorMessage = msg;
    await opts.onEvent?.({ kind: "error", error: msg });
  }

  return {
    finalText,
    structured,
    tokenUsage,
    costUsdCents: Math.round(costUsd * 100),
    error: errorMessage,
    sessionId,
  };
}

async function handleMessage(msg: SDKMessage, cb?: (e: AgentEvent) => void | Promise<void>) {
  if (!cb) return;
  const type = (msg as { type: string }).type;
  switch (type) {
    case "system": {
      await cb({ kind: "system", content: "session started" });
      break;
    }
    case "assistant": {
      const m = msg as unknown as {
        message: { content: Array<{ type: string; text?: string; name?: string; input?: unknown }> };
      };
      for (const block of m.message?.content ?? []) {
        if (block.type === "text" && block.text?.trim()) {
          const text = sanitizeAssistantTextForLog(block.text);
          if (text) {
            await cb({ kind: "assistant_text", content: text });
          }
        } else if (block.type === "tool_use") {
          await cb({
            kind: "tool_use",
            toolName: block.name,
            toolInput: block.input,
          });
        }
      }
      break;
    }
    case "user": {
      const m = msg as unknown as {
        message: { content: Array<{ type: string; content?: unknown }> };
      };
      for (const block of m.message?.content ?? []) {
        if (block.type === "tool_result") {
          await cb({ kind: "tool_result", toolResult: block.content });
        }
      }
      break;
    }
    case "result": {
      const r = msg as unknown as {
        total_cost_usd?: number;
        usage?: { input_tokens?: number; output_tokens?: number };
        result?: string;
      };
      const tokenUsage =
        (r.usage?.input_tokens ?? 0) + (r.usage?.output_tokens ?? 0);
      if (typeof r.result === "string" && r.result.trim()) {
        // 结果文本本身可能是 JSON，不直接转发到对话流，避免把结构化输出刷到日志里。
      }
      await cb({
        kind: "result",
        content: undefined,
        tokenUsage,
        costUsd: r.total_cost_usd,
      });
      break;
    }
  }
}

function sanitizeAssistantTextForLog(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "";

  // 纯 JSON/数组响应不进入对话日志。
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    return "";
  }

  // 若同一条对话里夹带了 ```json 代码块，只保留前面的动作描述。
  const jsonFenceIndex = trimmed.search(/```\s*json\b/i);
  if (jsonFenceIndex >= 0) {
    return trimmed.slice(0, jsonFenceIndex).trim();
  }

  // 兜底：存在普通代码块时也只保留前置文本，避免结构化结果混入。
  const anyFenceIndex = trimmed.indexOf("```");
  if (anyFenceIndex >= 0) {
    return trimmed.slice(0, anyFenceIndex).trim();
  }

  return trimmed;
}

/**
 * Extract JSON object from text that may have surrounding prose / markdown fences.
 */
export function extractJson<T = unknown>(text: string): T | null {
  const candidates: string[] = [];

  const jsonFence = text.match(/```json\s*([\s\S]*?)\s*```/);
  if (jsonFence) candidates.push(jsonFence[1]);

  const anyFence = text.match(/```\s*([\s\S]*?)\s*```/);
  if (anyFence && anyFence[1] !== jsonFence?.[1]) candidates.push(anyFence[1]);

  candidates.push(text);

  const first = text.indexOf("{");
  const last = text.lastIndexOf("}");
  if (first >= 0 && last > first) candidates.push(text.slice(first, last + 1));

  for (const raw of candidates) {
    try {
      return JSON.parse(raw) as T;
    } catch {
      // try next candidate
    }
  }

  for (const raw of candidates) {
    const repaired = repairJsonQuotes(raw);
    if (repaired !== raw) {
      try {
        return JSON.parse(repaired) as T;
      } catch {
        // repair didn't help — try next
      }
    }
  }

  return null;
}

/**
 * Attempt to fix unescaped double quotes inside JSON string values.
 * Handles the common LLM issue: "reason": "含"C++"字样" → "reason": "含\"C++\"字样"
 */
function repairJsonQuotes(text: string): string {
  let result = "";
  let inString = false;
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    if (ch === "\\" && inString && i + 1 < text.length) {
      result += ch + text[i + 1];
      i += 2;
      continue;
    }

    if (ch === '"') {
      if (!inString) {
        inString = true;
        result += ch;
      } else {
        let j = i + 1;
        while (j < text.length && (text[j] === " " || text[j] === "\t")) j++;
        const next = j < text.length ? text[j] : "";
        if (
          next === "" ||
          next === "," ||
          next === "}" ||
          next === "]" ||
          next === ":" ||
          next === "\n" ||
          next === "\r"
        ) {
          inString = false;
          result += ch;
        } else {
          result += '\\"';
        }
      }
    } else {
      result += ch;
    }

    i++;
  }

  return result;
}
