"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import {
  saveApiKey,
  clearApiKey,
  testApiKey,
  saveGithubPat,
  saveBaseUrl,
  saveModel,
} from "@/app/actions/settings";
import { CheckCircle2, Loader2 } from "lucide-react";

const DEFAULT_BASE_URL = "https://api.anthropic.com";
const DEFAULT_MODEL = "sonnet[1m]";

// 模型输入说明位于下方

export function SettingsForm({
  hasKey,
  hasPat,
  baseUrl,
  model,
}: {
  hasKey: boolean;
  hasPat: boolean;
  baseUrl: string;
  model: string;
}) {
  const [apiKey, setApiKey] = useState("");
  const [githubPat, setGithubPat] = useState("");
  const [baseUrlInput, setBaseUrlInput] = useState(baseUrl);
  const [modelInput, setModelInput] = useState(model);
  const [pending, start] = useTransition();
  const isCustomBase = baseUrl !== DEFAULT_BASE_URL;
  

  async function handleSaveKey() {
    if (!apiKey) {
      toast.error("请输入 API Key");
      return;
    }
    start(async () => {
      const r = await saveApiKey(apiKey);
      if (r.ok) {
        toast.success("API Key 已保存");
        setApiKey("");
      } else {
        toast.error(r.error ?? "保存失败");
      }
    });
  }

  async function handleSaveBaseUrl() {
    start(async () => {
      const r = await saveBaseUrl(baseUrlInput);
      if (r.ok) {
        toast.success(baseUrlInput.trim() ? "Base URL 已保存" : "已恢复为官方 API");
      } else {
        toast.error(r.error ?? "保存失败");
      }
    });
  }

  async function handleSaveModel() {
    start(async () => {
      const r = await saveModel(modelInput);
      if (r.ok) {
        toast.success(modelInput.trim() ? `已切换到 ${modelInput}` : "已恢复为默认模型");
      } else {
        toast.error(r.error ?? "保存失败");
      }
    });
  }

  async function handleTest() {
    start(async () => {
      const r = await testApiKey();
      if (r.ok) {
        toast.success("连接成功", {
          description: `模型: ${r.model ?? "?"}${r.oneMB ? " (+1M beta)" : ""}\n认证: ${r.auth ?? "?"}\n端点: ${r.baseUrl ?? ""}\n回复: ${r.reply?.slice(0, 80) ?? ""}`,
        });
      } else {
        toast.error("连接失败", { description: r.error });
      }
    });
  }

  async function handleClear() {
    start(async () => {
      await clearApiKey();
      toast.success("已清除");
    });
  }

  async function handleSavePat() {
    start(async () => {
      const r = await saveGithubPat(githubPat);
      if (r.ok) {
        toast.success(githubPat ? "GitHub Token 已保存" : "已清除 Token");
        setGithubPat("");
      }
    });
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Label>Anthropic API Key</Label>
        {hasKey ? (
          <p className="text-sm text-green-600 dark:text-green-500 flex items-center gap-1">
            <CheckCircle2 className="h-4 w-4" />
            已配置（如需更换请直接输入新 Key）
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">未配置</p>
        )}
        <div className="flex gap-2">
          <Input
            type="password"
            placeholder="sk-ant-... 或第三方中转的 Key"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            disabled={pending}
          />
          <Button onClick={handleSaveKey} disabled={pending || !apiKey}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" />}
            保存
          </Button>
        </div>
      </div>

      <div className="space-y-2">
        <Label>API Base URL</Label>
        <p className="text-sm text-muted-foreground">
          可选。留空使用官方 {DEFAULT_BASE_URL}；填写兼容端点以使用代理或自建网关。
        </p>
        {isCustomBase && (
          <p className="text-sm text-blue-600 dark:text-blue-400 flex items-center gap-1">
            <CheckCircle2 className="h-4 w-4" />
            当前使用自定义 URL
          </p>
        )}
        <div className="flex gap-2">
          <Input
            type="url"
            placeholder={DEFAULT_BASE_URL}
            value={baseUrlInput}
            onChange={(e) => setBaseUrlInput(e.target.value)}
            disabled={pending}
          />
          <Button onClick={handleSaveBaseUrl} disabled={pending} variant="outline">
            保存
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">示例：<code>https://api.example.com</code>（无需 /v1）</p>
      </div>

      <div className="space-y-2">
        <Label>模型</Label>
        <div className="text-sm text-muted-foreground space-y-1">
          <p>输入模型别名或完整模型 ID。</p>
          {/* 简化：仅提示可输入模型别名或完整模型 ID */}
        </div>
        {/* 预设已移除，仅保留手动输入 */}
        <div className="flex gap-2 mt-2">
          <Input
            placeholder={DEFAULT_MODEL}
            value={modelInput}
            onChange={(e) => setModelInput(e.target.value)}
            disabled={pending}
            className="font-mono text-xs"
          />
          <Button onClick={handleSaveModel} disabled={pending} variant="outline">
            保存
          </Button>
        </div>
        <div className="text-xs text-muted-foreground">
          当前：<Badge variant="secondary" className="font-mono ml-1">{model}</Badge>
          {/* 无额外上下文提示 */}
        </div>
      </div>

      <div className="flex gap-2">
        <Button onClick={handleTest} variant="outline" disabled={pending || !hasKey}>
          测试连接
        </Button>
        {hasKey && (
          <Button onClick={handleClear} variant="ghost" disabled={pending}>
            清除 API Key
          </Button>
        )}
      </div>

      <Separator />

      <div className="space-y-2">
        <Label>GitHub Personal Access Token（可选）</Label>
        <p className="text-sm text-muted-foreground">用于克隆私有仓库，建议仅授予 `repo:read` 权限。</p>
        {hasPat && (
          <p className="text-sm text-green-600 dark:text-green-500 flex items-center gap-1">
            <CheckCircle2 className="h-4 w-4" />
            已配置
          </p>
        )}
        <div className="flex gap-2">
          <Input
            type="password"
            placeholder="ghp_..."
            value={githubPat}
            onChange={(e) => setGithubPat(e.target.value)}
            disabled={pending}
          />
          <Button onClick={handleSavePat} disabled={pending}>
            保存
          </Button>
        </div>
      </div>
    </div>
  );
}
