import { NewProjectForm } from "./new-project-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { hasApiKeyConfigured } from "@/app/actions/settings";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";

export const dynamic = "force-dynamic";

export default async function NewProjectPage() {
  const hasKey = await hasApiKeyConfigured();

  return (
    <div className="container py-10 max-w-2xl">
      <h1 className="text-3xl font-bold tracking-tight mb-1">接入 Git 仓库</h1>
      <p className="text-muted-foreground mb-8">
        CodeForge 会把仓库 clone 到本地，然后用 Claude 自动分析并生成项目概览。
      </p>

      {!hasKey && (
        <Card className="mb-6 border-yellow-500/50 bg-yellow-500/5">
          <CardContent className="flex items-center gap-3 py-4">
            <AlertTriangle className="h-5 w-5 text-yellow-500 shrink-0" />
            <div className="flex-1 text-sm">
              还没有配置 Anthropic API Key，分析会失败。
            </div>
            <Button asChild variant="outline" size="sm">
              <Link href="/settings">去配置</Link>
            </Button>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>新项目</CardTitle>
          <CardDescription>目前仅支持公开仓库和配置了 GitHub PAT 的私有仓库</CardDescription>
        </CardHeader>
        <CardContent>
          <NewProjectForm />
        </CardContent>
      </Card>
    </div>
  );
}
