import Link from "next/link";
import { getAllProjects } from "@/lib/db/queries";
import { Card, CardContent, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ArrowRight, Clock3, GitBranch, Layers3, Plus, Sparkles } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { zhCN } from "date-fns/locale";

export const dynamic = "force-dynamic";

function formatRelativeTime(date: Date | null) {
  if (!date) return "尚未同步";
  return `${formatDistanceToNow(date, { locale: zhCN })}前同步`;
}

function formatShortTime(date: Date | null) {
  if (!date) return "暂无记录";
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default async function Home() {
  const projects = await getAllProjects();
  const totalProjects = projects.length;
  const syncedProjects = projects.filter((project) => project.lastSyncedAt).length;
  const unsyncedProjects = totalProjects - syncedProjects;

  return (
    <div className="relative overflow-hidden">
      <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(circle_at_top_left,_rgba(251,191,36,0.12),transparent_28%),radial-gradient(circle_at_top_right,_rgba(56,189,248,0.10),transparent_26%)]" />

      <div className="container py-10 lg:py-12">
        <Card className="mb-6 overflow-hidden border-border/60 bg-card/80 shadow-[0_20px_60px_rgba(0,0,0,0.08)] backdrop-blur-xl">
          <CardContent className="flex flex-col gap-6 p-8 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-3xl space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <Badge variant="secondary" className="gap-1.5 rounded-full px-3 py-1 text-xs">
                  <Sparkles className="h-3.5 w-3.5" />
                  Project Command Center
                </Badge>
              </div>

              <div className="space-y-3">
                <h1 className="text-balance text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
                  项目概览
                </h1>
                <p className="max-w-2xl text-pretty text-base leading-7 text-muted-foreground sm:text-lg">
                  统一查看仓库、同步状态和项目入口。
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-3">
              <Button asChild size="lg" className="rounded-full px-6 shadow-lg shadow-primary/20">
                <Link href="/projects/new">
                  <Plus className="h-4 w-4" />
                  新建项目
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="rounded-full px-6">
                <Link href="/settings">设置</Link>
              </Button>
            </div>
          </CardContent>
        </Card>

        <div className="mb-8 grid gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-border/60 bg-card/80 p-4 shadow-sm backdrop-blur">
            <div className="mb-2 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
              <Layers3 className="h-4 w-4" />
              项目总数
            </div>
            <div className="text-3xl font-semibold tracking-tight">{totalProjects}</div>
          </div>
          <div className="rounded-2xl border border-border/60 bg-card/80 p-4 shadow-sm backdrop-blur">
            <div className="mb-2 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
              <Clock3 className="h-4 w-4" />
              已同步
            </div>
            <div className="text-3xl font-semibold tracking-tight">{syncedProjects}</div>
          </div>
          <div className="rounded-2xl border border-border/60 bg-card/80 p-4 shadow-sm backdrop-blur">
            <div className="mb-2 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
              <GitBranch className="h-4 w-4" />
              待同步
            </div>
            <div className="text-3xl font-semibold tracking-tight">{unsyncedProjects}</div>
          </div>
        </div>

        {projects.length === 0 ? (
          <Card className="overflow-hidden border-border/70 bg-card/85 shadow-[0_20px_60px_rgba(0,0,0,0.06)] backdrop-blur-xl">
            <CardContent className="flex flex-col items-center justify-center px-6 py-20 text-center sm:px-10">
              <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-3xl bg-primary/10 text-primary">
                <GitBranch className="h-8 w-8" />
              </div>
              <h2 className="text-2xl font-semibold tracking-tight">还没有项目</h2>
              <div className="mt-8 flex flex-wrap justify-center gap-3">
                <Button asChild size="lg" className="rounded-full px-6">
                  <Link href="/projects/new">
                    <Plus className="h-4 w-4" />
                    新建项目
                  </Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-5">
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {projects.map((project) => (
                <Link key={project.id} href={`/projects/${project.id}`}>
                  <Card className="group h-full overflow-hidden border-border/60 bg-card/85 transition-all duration-300 hover:-translate-y-1 hover:border-primary/40 hover:shadow-[0_24px_60px_rgba(0,0,0,0.12)]">
                    <CardContent className="space-y-4 p-6">
                      <div className="flex items-start justify-between gap-4">
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <CardTitle className="text-lg">{project.name}</CardTitle>
                            <Badge variant={project.lastSyncedAt ? "secondary" : "outline"} className="rounded-full px-2.5 py-0.5">
                              {project.lastSyncedAt ? "已同步" : "待同步"}
                            </Badge>
                          </div>
                          <p className="truncate text-sm text-muted-foreground">{project.gitUrl}</p>
                        </div>
                        <ArrowRight className="h-4 w-4 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-foreground" />
                      </div>

                      <div className="flex items-center justify-between text-sm text-muted-foreground">
                        <span>创建于 {formatShortTime(project.createdAt)}</span>
                        <span>{formatRelativeTime(project.lastSyncedAt)}</span>
                      </div>
                    </CardContent>
                  </Card>
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
