"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Progress } from "@/components/ui/progress";
import { Loader2, CheckCircle2, XCircle, AlertTriangle, Wrench, MessageSquare } from "lucide-react";

interface LogEntry {
  ts?: number;
  kind?: string;
  message?: string;
  content?: string;
  toolName?: string;
  toolInput?: unknown;
  error?: string;
}

export function AgentRunStream({ runId }: { runId: string }) {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [finalOutput, setFinalOutput] = useState<unknown | null>(null);
  const [status, setStatus] = useState<"running" | "done" | "failed">("running");
  const [showAssistant, setShowAssistant] = useState(true);
  const logsEndRef = useRef<HTMLDivElement>(null);
  const terminalStatusRef = useRef<"running" | "done" | "failed">("running");
  const router = useRouter();

  const applyTerminalStatus = (next: "done" | "failed") => {
    const current = terminalStatusRef.current;
    if (current === "done") return;
    if (current === "failed" && next === "done") {
      terminalStatusRef.current = "done";
      setStatus("done");
      return;
    }
    terminalStatusRef.current = next;
    setStatus(next);
  };

  useEffect(() => {
    terminalStatusRef.current = "running";
    setStatus("running");
    const es = new EventSource(`/api/agent-runs/${runId}/stream`);
    es.addEventListener("log", (e) => {
      try {
        const data = JSON.parse(e.data) as LogEntry;
        setLogs((prev) => [...prev, data]);
      } catch {}
    });
    es.addEventListener("output", (e) => {
      try {
        const data = JSON.parse(e.data) as unknown;
        setFinalOutput(data);
      } catch {
        setFinalOutput((e as MessageEvent).data as string);
      }
    });
    es.addEventListener("status", (e) => {
      const next = (e as MessageEvent).data as string;
      if (next === "done" || next === "failed" || next === "cancelled") {
        applyTerminalStatus(next === "done" ? "done" : "failed");
        router.refresh();
      }
    });
    es.addEventListener("complete", (e) => {
      const next = (e as MessageEvent).data as string;
      applyTerminalStatus(next === "done" ? "done" : "failed");
      es.close();
      router.refresh();
    });
    es.addEventListener("error", (e) => {
      if (terminalStatusRef.current !== "running") return;
      try {
        const raw = JSON.parse((e as MessageEvent).data) as string;
        if (raw) {
          setLogs((prev) => [
            ...prev,
            {
              kind: "error",
              message: raw,
            },
          ]);
        }
      } catch {
        // 不再展示流断开兜底错误，避免把正常完成误判成失败。
      }
      es.close();
      router.refresh();
    });
    return () => es.close();
  }, [runId, router]);

  useEffect(() => {
    logsEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs]);

  const visibleLogs = (showAssistant ? logs : logs.filter((l) => l.kind !== "assistant_text")).filter((l) => {
    if (shouldHideEntry(l)) return false;
    const text = extractLogBody(l);
    return text.length > 0;
  });
  const assistantCount = logs.filter((l) => l.kind === "assistant_text").length;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm">
        {status === "running" && <Loader2 className="h-4 w-4 animate-spin text-primary" />}
        {status === "done" && <CheckCircle2 className="h-4 w-4 text-green-500" />}
        {status === "failed" && <XCircle className="h-4 w-4 text-destructive" />}
        <span className="font-medium">
          {status === "running" ? "分析中" : status === "done" ? "完成" : "失败"}
        </span>
        <span className="text-muted-foreground text-xs">
          {logs.length} 条日志
        </span>
        {assistantCount > 0 && (
          <button
            type="button"
            className="ml-auto text-xs text-muted-foreground hover:text-foreground underline-offset-2 hover:underline"
            onClick={() => setShowAssistant((v) => !v)}
          >
            {showAssistant ? "隐藏 Agent 对话" : `显示 Agent 对话（${assistantCount}）`}
          </button>
        )}
      </div>

      {status === "running" && <Progress value={Math.min(95, logs.length * 2)} />}

      <div className="max-h-64 overflow-y-auto bg-muted/40 rounded-md p-3 space-y-1 font-mono text-xs">
        {visibleLogs.length === 0 && (
          <p className="text-muted-foreground">等待日志…</p>
        )}
        {visibleLogs.map((l, i) => (
          <LogLine key={i} entry={l} />
        ))}
        <div ref={logsEndRef} />
      </div>

      {finalOutput !== null && (
        <div className="rounded-md border bg-background p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-medium text-muted-foreground">最终结果 JSON</div>
            <div className="text-[10px] text-muted-foreground">来自 `agent_runs.output_json`</div>
          </div>
          <pre className="max-h-80 overflow-x-auto overflow-y-auto rounded border bg-muted/20 p-3 text-[11px] leading-5 whitespace-pre-wrap break-words">
            {formatFinalOutput(finalOutput)}
          </pre>
        </div>
      )}
    </div>
  );
}

function LogLine({ entry }: { entry: LogEntry }) {
  const kind = entry.kind ?? "info";
  const Icon =
    kind === "tool_use"
      ? Wrench
      : kind === "assistant_text"
      ? MessageSquare
      : kind === "error"
      ? XCircle
      : kind === "warn"
      ? AlertTriangle
      : CheckCircle2;
  const color =
    kind === "error"
      ? "text-destructive"
      : kind === "warn"
      ? "text-yellow-500"
      : kind === "tool_use"
      ? "text-blue-500"
      : "text-muted-foreground";

  const kindLabel: Record<string, string> = {
    info: "信息",
    warn: "警告",
    error: "错误",
    system: "系统",
    assistant_text: "对话",
    tool_use: "工具",
    tool_result: "工具结果",
    result: "结果",
    done: "完成",
  };

  const ts = typeof entry.ts === "number" ? new Date(entry.ts).toLocaleTimeString("zh-CN", { hour12: false }) : null;

  const body = extractLogBody(entry);

  return (
    <div className="flex gap-2 items-start rounded-sm px-1 py-0.5 hover:bg-background/70">
      <Icon className={`h-3 w-3 mt-0.5 shrink-0 ${color}`} />
      <span className="text-[10px] text-muted-foreground shrink-0 w-16">{ts ?? "--:--:--"}</span>
      <span className="text-[10px] shrink-0 px-1 rounded border border-border text-muted-foreground">
        {kindLabel[kind] ?? kind}
      </span>
      <span className="flex-1 break-all">{body}</span>
    </div>
  );
}

function extractLogBody(entry: LogEntry): string {
  if (entry.toolName) {
    return formatToolLog(entry.toolName, entry.toolInput);
  }
  if (entry.message) return entry.message.trim();
  if (entry.content) return entry.content.slice(0, 400).trim();
  if (entry.error) return entry.error.trim();
  return "";
}

function formatFinalOutput(output: unknown): string {
  if (typeof output === "string") return output.trim();
  try {
    return JSON.stringify(output, null, 2);
  } catch {
    return String(output);
  }
}

function formatToolLog(toolName: string, toolInput: unknown): string {
  const name = toolName.toLowerCase();
  const input = asRecord(toolInput);

  if (name.includes("read")) {
    const file = getString(input, ["file_path", "filePath", "path"]);
    return file ? `尝试读取 ${shortPath(file)} 文件` : "尝试读取文件";
  }

  if (name.includes("bash") || name.includes("terminal") || name.includes("command")) {
    const cmd = getString(input, ["command", "cmd", "script"]);
    return cmd ? `执行 ${cmd.slice(0, 180)} 命令` : "执行命令";
  }

  if (name.includes("grep")) {
    const query = getString(input, ["query", "pattern"]);
    return query ? `正在搜索：${query.slice(0, 120)}` : "正在执行文本搜索";
  }

  if (name.includes("glob") || name.includes("file_search") || name.includes("ls")) {
    const query = getString(input, ["query", "path"]);
    return query ? `正在枚举文件：${query.slice(0, 120)}` : "正在枚举文件";
  }

  return `正在调用 ${toolName}`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function getString(obj: Record<string, unknown> | null, keys: string[]): string | null {
  if (!obj) return null;
  for (const key of keys) {
    const v = obj[key];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return null;
}

function shortPath(p: string): string {
  const normalized = p.replace(/\\/g, "/");
  const marker = "/.codeforge/repos/";
  const idx = normalized.toLowerCase().indexOf(marker);
  if (idx >= 0) {
    const rest = normalized.slice(idx + marker.length);
    const slash = rest.indexOf("/");
    if (slash >= 0) return rest.slice(slash + 1) || ".";
    return ".";
  }

  // 其他绝对路径只显示最后两段，避免把外部机器路径直接暴露给用户。
  const parts = normalized.split("/").filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[parts.length - 2]}/${parts[parts.length - 1]}`;
  }
  return parts[0] ?? normalized;
}

function shouldHideEntry(entry: LogEntry): boolean {
  const kind = entry.kind ?? "";
  const content = typeof entry.content === "string" ? entry.content.trim() : "";
  if (!content) return false;

  // 隐藏最终 JSON 结果，避免把结构化输出刷进实时日志。
  if (kind === "assistant_text" || kind === "result") {
    if (
      content.startsWith("```json") ||
      content.includes("```json") ||
      content.startsWith("{") ||
      content.startsWith("[")
    ) {
      return true;
    }
  }
  return false;
}
