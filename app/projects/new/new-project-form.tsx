"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { createProject } from "@/app/actions/projects";

export function NewProjectForm() {
  const [pending, start] = useTransition();
  const [url, setUrl] = useState("");
  const [desc, setDesc] = useState("");

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData();
    data.set("gitUrl", url);
    data.set("description", desc);
    start(async () => {
      const res = await createProject(data);
      if (res && !res.ok) {
        toast.error(res.error ?? "创建失败");
      }
      // 成功则 redirect 到项目页（由 server action 处理）
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="gitUrl">Git URL 或本地路径</Label>
        <Input
          id="gitUrl"
          placeholder="https://github.com/vercel/swr 或 C:\Users\me\my-repo"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          required
          disabled={pending}
        />
        <p className="text-xs text-muted-foreground">
          支持 HTTPS URL 和本地 git 仓库路径（自动识别）。SSH URL 在 Phase 3 支持。
        </p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="description">项目描述（可选）</Label>
        <Textarea
          id="description"
          placeholder="这个项目是做什么的..."
          value={desc}
          onChange={(e) => setDesc(e.target.value)}
          disabled={pending}
          rows={3}
        />
      </div>
      <Button type="submit" disabled={pending || !url} className="w-full">
        {pending && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
        接入并分析
      </Button>
    </form>
  );
}
