import { notFound } from "next/navigation";
import { getProject, getAgentRunsForProject } from "@/lib/db/queries";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatDistanceToNow } from "date-fns";
import { zhCN } from "date-fns/locale";
import { CheckCircle2, XCircle, Loader2 } from "lucide-react";

export const dynamic = "force-dynamic";

const KIND_LABEL: Record<string, string> = {
  analyze_project: "代码库分析",
  decompose_tasks: "目标拆解",
  sync_commits: "同步提交",
};

const STATUS_COLOR: Record<string, string> = {
  pending: "bg-muted",
  running: "bg-blue-500/20 text-blue-600",
  done: "bg-green-500/20 text-green-600",
  failed: "bg-destructive/20 text-destructive",
  cancelled: "bg-muted",
};

export default async function HistoryPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const project = await getProject(id);
  if (!project) notFound();

  const runs = await getAgentRunsForProject(id, 100);

  const totalTokens = runs.reduce((a, b) => a + (b.tokenUsage ?? 0), 0);
  const totalCostCents = runs.reduce((a, b) => a + (b.costUsdCents ?? 0), 0);

  return (
    <div className="container py-8 space-y-6">
      <div className="grid grid-cols-3 gap-4">
        <Card>
          <CardContent className="pt-6">
            <div className="text-sm text-muted-foreground">总 Agent 运行</div>
            <div className="text-2xl font-bold mt-1">{runs.length}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="text-sm text-muted-foreground">消耗 Tokens</div>
            <div className="text-2xl font-bold mt-1">{totalTokens.toLocaleString()}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="text-sm text-muted-foreground">累计成本</div>
            <div className="text-2xl font-bold mt-1">
              ${(totalCostCents / 100).toFixed(4)}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">运行历史</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {runs.length === 0 ? (
            <p className="text-center py-12 text-muted-foreground">还没有运行</p>
          ) : (
            <div className="divide-y">
              {runs.map((r) => (
                <RunRow key={r.id} run={r} />
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function RunRow({ run }: { run: Awaited<ReturnType<typeof getAgentRunsForProject>>[number] }) {
  let parsedOutput: unknown = null;
  if (run.output) {
    try { parsedOutput = JSON.parse(run.output); } catch {}
  }
  let parsedLogs: unknown[] = [];
  if (run.logsJson) {
    try { parsedLogs = JSON.parse(run.logsJson) as unknown[]; } catch {}
  }
  const hasDetails = !!run.error || !!parsedOutput || parsedLogs.length > 0;

  return (
    <details className="group">
      <summary className="px-6 py-3 flex items-center gap-4 hover:bg-accent/40 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
        <div className="shrink-0">
          {run.status === "running" && <Loader2 className="h-4 w-4 animate-spin text-blue-500" />}
          {run.status === "pending" && <Loader2 className="h-4 w-4 text-muted-foreground" />}
          {run.status === "done" && <CheckCircle2 className="h-4 w-4 text-green-500" />}
          {run.status === "failed" && <XCircle className="h-4 w-4 text-destructive" />}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-medium text-sm">{KIND_LABEL[run.kind] ?? run.kind}</span>
            <Badge className={`text-xs ${STATUS_COLOR[run.status] ?? ""}`} variant="outline">
              {run.status}
            </Badge>
            {hasDetails && (
              <span className="text-xs text-muted-foreground group-open:hidden">点击展开</span>
            )}
          </div>
          <div className="text-xs text-muted-foreground mt-0.5 truncate">
            {formatDistanceToNow(run.createdAt, { locale: zhCN })}前
            {run.tokenUsage ? ` · ${run.tokenUsage.toLocaleString()} tokens` : ""}
            {run.costUsdCents ? ` · $${(run.costUsdCents / 100).toFixed(4)}` : ""}
            {run.error && (
              <span className="text-destructive"> · {run.error.split("\n")[0].slice(0, 100)}</span>
            )}
          </div>
        </div>
      </summary>
      {hasDetails && (
        <div className="px-6 pb-4 pt-1 space-y-3 bg-muted/20">
          {run.error && (
            <div>
              <div className="text-xs font-medium text-destructive mb-1">错误详情</div>
              <pre className="text-xs bg-destructive/5 border border-destructive/20 rounded p-2 overflow-x-auto whitespace-pre-wrap break-words">
                {run.error}
              </pre>
            </div>
          )}
          {parsedOutput !== null && (
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <div className="text-xs font-medium text-muted-foreground">最终结果 JSON</div>
                <div className="text-[10px] text-muted-foreground">来自 `agent_runs.output_json`</div>
              </div>
              <pre className="text-xs bg-background border rounded p-3 overflow-x-auto max-h-96 whitespace-pre-wrap break-words leading-5">
                {formatParsedOutput(parsedOutput)}
              </pre>
            </div>
          )}
          {parsedLogs.length > 0 && (
            <div>
              <div className="text-xs font-medium text-muted-foreground mb-1">
                日志（{parsedLogs.length}）
              </div>
              <div className="text-xs bg-background border rounded p-2 max-h-64 overflow-y-auto space-y-0.5 font-mono">
                {parsedLogs.map((log, i) => (
                  <div key={i} className="break-words">
                    {summarizeLog(log)}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </details>
  );
}

function summarizeLog(log: unknown): string {
  if (!log || typeof log !== "object") return String(log);
  const l = log as Record<string, unknown>;
  const kind = (l.kind ?? "") as string;
  const prefix = kind ? `[${kind}] ` : "";
  if (typeof l.toolName === "string") {
    return prefix + formatToolLog(l.toolName, l.toolInput);
  }
  if (typeof l.message === "string") return prefix + l.message;
  if (typeof l.content === "string") return prefix + (l.content as string).slice(0, 200);
  if (l.error) return prefix + String(l.error);
  return prefix + JSON.stringify(l).slice(0, 200);
}

function formatParsedOutput(output: unknown): string {
  if (typeof output === "string") return output;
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
