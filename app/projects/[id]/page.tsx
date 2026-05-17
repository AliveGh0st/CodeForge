import { notFound } from "next/navigation";
import { getProject, getLatestAnalysis, getRecentCommits, getAgentRunsForProject } from "@/lib/db/queries";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { LanguagePieChart, type LanguageDatum } from "@/components/charts/language-pie";
import { CommitActivityChart } from "@/components/charts/commit-activity";
import { AnalysisTrigger } from "./analysis-trigger";
import { AgentRunStream } from "@/components/agent/agent-run-stream";
import { ProjectComponentGraph } from "@/components/project/component-graph";
import { GitCommit, FileCode, Layers, Clock3, ArrowRight } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { zhCN } from "date-fns/locale";

export const dynamic = "force-dynamic";

interface OverviewResult {
  name: string;
  oneLineDescription: string;
  projectOverview?: string;
  primaryLanguages: string[];
  techStack: Array<{ category: string; items: string[] }>;
  architectureSummary: string;
  keyFolders: Array<{ path: string; purpose: string }>;
  entryPoints: string[];
  buildRunInstructions: string | null;
  notableFiles: string[];
  componentGraph?: {
    summary: string;
    mermaid: string;
    nodeColors?: Record<string, string>;
  };
  mainFlowGraph?: {
    summary: string;
    mermaid: string;
    nodeColors?: Record<string, string>;
  };
  suggestedNextSteps: string[];
  languageBreakdown: LanguageDatum[];
  totalFiles: number;
  commitLabels?: Array<{
    sha: string;
    label: "改进" | "重构" | "修复" | "性能" | "测试" | "文档" | "依赖" | "构建" | "样式" | "其他";
    reason?: string;
    evidenceFiles?: string[];
  }>;
}

function commitLabelClass(
  label: "改进" | "重构" | "修复" | "性能" | "测试" | "文档" | "依赖" | "构建" | "样式" | "其他"
): string {
  if (label === "修复") {
    return "border-red-500/30 bg-red-500/10 text-red-600";
  }
  if (label === "重构") {
    return "border-blue-500/30 bg-blue-500/10 text-blue-600";
  }
  if (label === "改进") {
    return "border-emerald-500/30 bg-emerald-500/10 text-emerald-600";
  }
  if (label === "性能") {
    return "border-amber-500/30 bg-amber-500/10 text-amber-700";
  }
  if (label === "测试") {
    return "border-violet-500/30 bg-violet-500/10 text-violet-700";
  }
  if (label === "文档") {
    return "border-sky-500/30 bg-sky-500/10 text-sky-700";
  }
  if (label === "依赖") {
    return "border-cyan-500/30 bg-cyan-500/10 text-cyan-700";
  }
  if (label === "构建") {
    return "border-orange-500/30 bg-orange-500/10 text-orange-700";
  }
  if (label === "样式") {
    return "border-pink-500/30 bg-pink-500/10 text-pink-700";
  }
  return "border-border bg-muted/60 text-muted-foreground";
}

function groupCommitsByDate(
  commits: Array<{ committedAt: Date }>
): Array<{ date: string; count: number }> {
  const map = new Map<string, number>();
  for (const c of commits) {
    const d = c.committedAt;
    const key = `${d.getMonth() + 1}/${d.getDate()}`;
    map.set(key, (map.get(key) ?? 0) + 1);
  }
  return Array.from(map.entries())
    .map(([date, count]) => ({ date, count }))
    .reverse();
}

function formatCommitRelativeTime(committedAt: Date): string {
  const diff = Date.now() - new Date(committedAt).getTime();
  if (diff <= 0) return "刚刚";

  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;
  const month = 30 * day;
  const year = 365 * day;

  if (diff < minute) return "刚刚";
  if (diff < hour) return `${Math.floor(diff / minute)}分钟前`;
  if (diff < day) return `${Math.floor(diff / hour)}h前`;
  if (diff < month) return `${Math.floor(diff / day)}天前`;
  if (diff < year) return `${Math.floor(diff / month)}月前`;
  return `${Math.floor(diff / year)}年前`;
}

function shortText(text: string, maxLength: number) {
  const trimmed = text.trim();
  if (trimmed.length <= maxLength) return trimmed;
  return `${trimmed.slice(0, maxLength - 1)}…`;
}

function formatCountLabel(count: number, label: string): string {
  return `${count} ${label}`;
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

function formatShare(part: number, total: number): string {
  if (total <= 0) return "0%";
  return `${((part / total) * 100).toFixed(part / total < 0.1 ? 1 : 0)}%`;
}

export default async function ProjectOverview({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ runId?: string }>;
}) {
  const { id } = await params;
  const { runId } = await searchParams;
  const project = await getProject(id);
  if (!project) notFound();

  const analysis = await getLatestAnalysis(id, "overview");
  const commits = await getRecentCommits(id, 30);
  const recentRuns = await getAgentRunsForProject(id, 5);

  const overview = analysis?.resultJson
    ? (JSON.parse(analysis.resultJson) as OverviewResult)
    : null;
  const projectOverview = overview?.projectOverview?.trim() || overview?.oneLineDescription || "";
  const languageRows = [...(overview?.languageBreakdown ?? [])]
    .map((language) => ({
      ...language,
      weight: language.bytes ?? language.lines ?? 0,
    }))
    .filter((language) => language.weight > 0)
    .sort((a, b) => b.weight - a.weight);
  const totalLanguageWeight = languageRows.reduce((sum, language) => sum + language.weight, 0);
  const topLanguages = languageRows.slice(0, 4);
  const commitLabelMap = new Map((overview?.commitLabels ?? []).map((item) => [item.sha, item]));
  const commitLabelOrder = ["修复", "重构", "改进", "性能", "测试", "文档", "依赖", "构建", "样式", "其他"] as const;
  const commitLabelDistMap = new Map<string, number>();
  for (const c of commits) {
    const label = commitLabelMap.get(c.sha)?.label ?? "其他";
    commitLabelDistMap.set(label, (commitLabelDistMap.get(label) ?? 0) + 1);
  }
  const commitLabelDist = commitLabelOrder
    .map((label) => ({ label, count: commitLabelDistMap.get(label) ?? 0 }))
    .filter((item) => item.count > 0);

  const runningAnalyze = recentRuns.find(
    (r) => r.kind === "analyze_project" && (r.status === "running" || r.status === "pending")
  );
  const selectedRun = runId ? recentRuns.find((r) => r.id === runId) : undefined;
  const activeRun = selectedRun ?? runningAnalyze;
  const activeRunId = activeRun?.id;
  const isActiveRunRunning = activeRun
    ? activeRun.status === "running" || activeRun.status === "pending"
    : false;

  return (
    <div className="container py-8">
      {activeRunId && isActiveRunRunning && (
        <Card className="mb-6 border-primary/40">
          <CardHeader>
            <CardTitle className="text-base">Agent 正在分析…</CardTitle>
          </CardHeader>
          <CardContent>
            <AgentRunStream runId={activeRunId} />
          </CardContent>
        </Card>
      )}

      {!overview && !activeRunId && (
        <Card className="border-dashed">
          <CardContent className="py-10 text-center">
            <p className="text-muted-foreground mb-4">尚未分析</p>
            <AnalysisTrigger projectId={id} />
          </CardContent>
        </Card>
      )}

      {overview && (
        <div className="space-y-6 lg:space-y-7">
          <Card className="overflow-hidden border-border/60 bg-card/80 shadow-[0_20px_60px_rgba(0,0,0,0.08)] backdrop-blur-xl">
            <CardContent className="flex flex-col gap-5 p-8 lg:flex-row lg:items-end lg:justify-between">
              <div className="max-w-3xl space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <Badge variant="secondary" className="rounded-full px-3 py-1">项目分析</Badge>
                  {analysis?.finishedAt && (
                    <span>{formatDistanceToNow(analysis.finishedAt, { locale: zhCN })}前完成</span>
                  )}
                  <span>{formatCountLabel(overview.totalFiles, "文件")}</span>
                  <span>{formatCountLabel(overview.languageBreakdown.length, "语言")}</span>
                </div>
                <div className="space-y-2">
                  <h2 className="text-3xl font-semibold tracking-tight">{project.name}</h2>
                  <p className="max-w-2xl text-pretty text-base leading-7 text-muted-foreground">
                    {shortText(overview.oneLineDescription, 120)}
                  </p>
                </div>
              </div>
              <AnalysisTrigger projectId={id} />
            </CardContent>
          </Card>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Card className="bg-card/80 backdrop-blur"><CardContent className="p-5"><div className="text-xs uppercase tracking-[0.16em] text-muted-foreground flex items-center gap-2"><FileCode className="h-4 w-4" />文件</div><div className="mt-2 text-3xl font-semibold tracking-tight">{overview.totalFiles}</div></CardContent></Card>
            <Card className="bg-card/80 backdrop-blur"><CardContent className="p-5"><div className="text-xs uppercase tracking-[0.16em] text-muted-foreground flex items-center gap-2"><Layers className="h-4 w-4" />语言</div><div className="mt-2 text-3xl font-semibold tracking-tight">{overview.languageBreakdown.length}</div></CardContent></Card>
            <Card className="bg-card/80 backdrop-blur"><CardContent className="p-5"><div className="text-xs uppercase tracking-[0.16em] text-muted-foreground flex items-center gap-2"><GitCommit className="h-4 w-4" />提交</div><div className="mt-2 text-3xl font-semibold tracking-tight">{commits.length}</div></CardContent></Card>
            <Card className="bg-card/80 backdrop-blur"><CardContent className="p-5"><div className="text-xs uppercase tracking-[0.16em] text-muted-foreground flex items-center gap-2"><ArrowRight className="h-4 w-4" />入口</div><div className="mt-2 text-3xl font-semibold tracking-tight">{overview.entryPoints.length}</div></CardContent></Card>
          </div>

          <div className="grid gap-4 xl:grid-cols-12 xl:items-start">
            <Card className="xl:col-span-12 border-border/60 bg-card/80 backdrop-blur">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-3">
                  <CardTitle className="text-base">架构摘要</CardTitle>
                  <Badge variant="outline" className="rounded-full px-3 py-1 text-xs">Overview</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="whitespace-pre-wrap break-words text-sm leading-7 text-muted-foreground">
                  {overview.architectureSummary}
                </p>
                {overview.buildRunInstructions && (
                  <div className="rounded-xl border bg-muted/30 p-4">
                    <div className="mb-2 text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">构建 / 启动</div>
                    <pre className="overflow-x-auto text-xs leading-6">{overview.buildRunInstructions}</pre>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="xl:col-span-12 overflow-hidden border-border/60 bg-card/80 shadow-[0_12px_40px_rgba(0,0,0,0.05)] backdrop-blur">
              <CardHeader className="pb-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <CardTitle className="text-base">语言分布</CardTitle>
                    <p className="text-xs leading-5 text-muted-foreground">
                      按代码体量统计，优先看主语言和长尾组成。
                    </p>
                  </div>
                  <Badge variant="outline" className="rounded-full px-3 py-1 text-xs">
                    {overview.languageBreakdown.length} 种语言
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="rounded-2xl border bg-background/60 p-4">
                  <LanguagePieChart data={overview.languageBreakdown} />
                </div>
                {topLanguages.length > 0 && (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {topLanguages.map((language, index) => (
                      <div
                        key={language.language}
                        className="rounded-xl border bg-background/60 px-3 py-2.5"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-semibold text-muted-foreground">
                              {index + 1}
                            </span>
                            <span className="truncate text-sm font-medium">{language.language}</span>
                          </div>
                          <span className="shrink-0 text-xs text-muted-foreground">
                            {formatShare(language.weight, totalLanguageWeight)}
                          </span>
                        </div>
                        <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
                          <span>{language.fileCount} 文件</span>
                          <span>{language.bytes != null ? formatBytes(language.bytes) : `${language.lines.toLocaleString()} 行`}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="xl:col-span-12 overflow-hidden border-border/60 bg-card/80 shadow-[0_12px_40px_rgba(0,0,0,0.05)] backdrop-blur">
              <CardHeader className="pb-4">
                <div className="space-y-1">
                  <CardTitle className="text-base">技术栈</CardTitle>
                  <p className="text-xs leading-5 text-muted-foreground">
                    按类别整理框架、运行时和基础设施依赖。
                  </p>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-3 md:grid-cols-2">
                  {overview.techStack.map((group) => (
                    <div key={group.category} className="rounded-xl border bg-background/60 p-3">
                      <div className="text-xs uppercase tracking-[0.14em] text-muted-foreground">{group.category}</div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {group.items.map((item) => (
                          <Badge key={item} variant="secondary" className="rounded-full px-2.5 py-1 text-xs font-medium">{item}</Badge>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card className="xl:col-span-12 overflow-hidden border-border/60 bg-card/80 shadow-[0_12px_40px_rgba(0,0,0,0.05)] backdrop-blur">
              <CardHeader className="pb-4">
                <div className="space-y-1">
                  <CardTitle className="text-base">关键目录</CardTitle>
                  <p className="text-xs leading-5 text-muted-foreground">
                    提炼最重要的目录与它们对应的职责。
                  </p>
                </div>
              </CardHeader>
              <CardContent className="space-y-2.5">
                <div className="grid gap-2 md:grid-cols-2">
                  {overview.keyFolders.map((f) => (
                  <div key={f.path} className="rounded-xl border bg-background/60 px-3 py-2.5">
                    <div className="truncate text-xs font-medium text-primary">{f.path}</div>
                    <div className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">{shortText(f.purpose, 64)}</div>
                  </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card className="xl:col-span-12 border-border/60 bg-card/80 backdrop-blur">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-3">
                  <CardTitle className="text-base">主流程链路图</CardTitle>
                  <Badge variant="outline" className="rounded-full px-3 py-1 text-xs">Flow</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-muted-foreground">{overview.mainFlowGraph?.summary || ""}</p>
                <ProjectComponentGraph
                  mermaid={overview.mainFlowGraph?.mermaid ?? "graph TD\n  起点[项目创建] --> 过程[主流程]"}
                  nodeColors={overview.mainFlowGraph?.nodeColors ?? {}}
                  forceDirection="LR"
                  renderMode="image"
                />
              </CardContent>
            </Card>

            <Card className="xl:col-span-12 border-border/60 bg-card/80 backdrop-blur">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-3">
                  <CardTitle className="text-base">项目组件图</CardTitle>
                  <Badge variant="outline" className="rounded-full px-3 py-1 text-xs">Structure</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-muted-foreground">{overview.componentGraph?.summary || ""}</p>
                <ProjectComponentGraph
                  mermaid={overview.componentGraph?.mermaid ?? "graph TD\n  仓库[代码仓库] --> 源码[源码目录]"}
                  nodeColors={overview.componentGraph?.nodeColors ?? {}}
                  renderMode="image"
                />
              </CardContent>
            </Card>

            {commits.length > 0 && (
              <Card className="xl:col-span-7 border-border/60 bg-card/80 backdrop-blur">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">近期提交</CardTitle>
                </CardHeader>
                <CardContent>
                  <CommitActivityChart data={groupCommitsByDate(commits)} labelData={commitLabelDist} />
                </CardContent>
              </Card>
            )}

            {commits.length > 0 && (
              <Card className="xl:col-span-5 border-border/60 bg-card/80 backdrop-blur">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">提交明细</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                    {commits.slice(0, 10).map((c) => {
                      const label = commitLabelMap.get(c.sha);
                      return (
                        <div key={c.id} title={label?.reason || ""} className="rounded-lg border bg-background/60 px-3 py-2.5 transition-colors hover:bg-accent/30">
                          <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px]">{c.sha.slice(0, 7)}</code>
                            <span className="truncate">{c.author}</span>
                            {label && (
                              <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium ${commitLabelClass(label.label)}`}>
                                {label.label}
                              </span>
                            )}
                            <span className="ml-auto inline-flex items-center gap-1 shrink-0">
                              <Clock3 className="h-3 w-3" />
                              {formatCommitRelativeTime(c.committedAt)}
                            </span>
                          </div>
                          <p className="mt-1.5 break-words text-xs leading-5 text-foreground/90">{c.message}</p>
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            )}

            <Card className="xl:col-span-12 border-border/60 bg-card/80 backdrop-blur">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-3">
                  <CardTitle className="text-base">下一步建议</CardTitle>
                  <Badge variant="outline" className="rounded-full px-3 py-1 text-xs">Next</Badge>
                </div>
              </CardHeader>
              <CardContent>
                <ul className="grid gap-2 md:grid-cols-2">
                  {overview.suggestedNextSteps.slice(0, 4).map((step, idx) => (
                    <li key={idx} className="flex gap-2 rounded-lg border bg-background/60 px-3 py-2 text-sm">
                      <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className="leading-6">{step}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
