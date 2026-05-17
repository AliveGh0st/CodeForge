import { notFound } from "next/navigation";
import { getProject } from "@/lib/db/queries";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Sparkles, Brain, Shield, GitMerge, Activity, Target } from "lucide-react";

export const dynamic = "force-dynamic";

const ROADMAP_FEATURES = [
  {
    icon: Brain,
    title: "自然语言项目查询",
    desc: "直接问：「哪些任务阻塞了 v2 发布？」「本周代码最大的变动是什么？」",
    phase: "Phase 4",
  },
  {
    icon: Target,
    title: "Spec-driven 工作流",
    desc: "从模糊需求生成 spec，再拆解成任务，最后生成代码",
    phase: "Phase 4",
  },
  {
    icon: Shield,
    title: "AI 代码审查",
    desc: "PR 创建后自动触发 code-reviewer agent 并在 GitHub 留言",
    phase: "Phase 4",
  },
  {
    icon: Activity,
    title: "风险预测",
    desc: "基于代码复杂度和历史数据，预测哪些任务可能延期",
    phase: "Phase 4",
  },
  {
    icon: GitMerge,
    title: "多 Agent 任务执行",
    desc: "一键派发任务给 Claude Code agent 自动开 PR",
    phase: "Phase 4",
  },
  {
    icon: Sparkles,
    title: "Vibe Score 健康度",
    desc: "代码复杂度、测试覆盖率、技术债、依赖新鲜度综合评分",
    phase: "Phase 4",
  },
];

export default async function InsightsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const project = await getProject(id);
  if (!project) notFound();

  return (
    <div className="container py-8 space-y-6">
      <Card className="border-primary/30 bg-primary/5">
        <CardContent className="py-6">
          <div className="flex items-start gap-3">
            <Sparkles className="h-5 w-5 text-primary shrink-0 mt-0.5" />
            <div>
              <h2 className="font-semibold">AI 洞察 · 即将到来</h2>
              <p className="text-sm text-muted-foreground mt-1">
                下面是 Phase 4 规划的 AI 原生能力。当前 MVP 已经实现了代码库分析和任务拆解。
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        {ROADMAP_FEATURES.map((f) => (
          <Card key={f.title}>
            <CardHeader>
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <f.icon className="h-4 w-4 text-primary" />
                  <CardTitle className="text-base">{f.title}</CardTitle>
                </div>
                <Badge variant="outline" className="text-xs">{f.phase}</Badge>
              </div>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">{f.desc}</p>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
