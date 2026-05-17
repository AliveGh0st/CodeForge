import "server-only";
import { z } from "zod";
import { runAgent, extractJson, type AgentEvent } from "./client";

const CommitTagSchema = z.enum([
  "改进",
  "重构",
  "修复",
  "性能",
  "测试",
  "文档",
  "依赖",
  "构建",
  "样式",
  "其他",
]);

export const CommitInsightSchema = z.object({
  sha: z.string().min(7),
  label: CommitTagSchema,
  reason: z.string().default(""),
  evidenceFiles: z.array(z.string()).default([]),
});

export const CommitAnalysisSchema = z.object({
  commits: z.array(CommitInsightSchema).default([]),
});

export type CommitInsight = z.infer<typeof CommitInsightSchema>;

export interface CommitInput {
  sha: string;
  message: string;
  committedAt: string;
  filesChanged: string[];
  diff: string;
}

export interface AnalyzeCommitOptions {
  projectId: string;
  commits: CommitInput[];
  onEvent?: (e: AgentEvent) => void | Promise<void>;
  signal?: AbortSignal;
}

export interface AnalyzeCommitResult {
  labels: CommitInsight[];
  tokenUsage: number;
  costUsdCents: number;
  rawText: string;
}

const SYSTEM_PROMPT = `你是 CodeForge 的提交分析 agent。你需要根据每条提交提供的真实代码差异（diff hunk）给提交打标签。

硬性规则：
1. 标签只能是：改进、重构、修复、性能、测试、文档、依赖、构建、样式、其他。
2. 必须以 diff 内容为主要依据，不能只根据 commit message 判断。
3. 如果 diff 信息不足以支持结论，标签使用“其他”，并在 reason 中明确说明信息不足。
4. reason 必须是简体中文，且 1-2 句话说明依据（例如改动了什么逻辑、修了什么错误分支、是否仅重命名/抽取）。
5. evidenceFiles 必须给出 1-5 个文件路径，来自该提交的 filesChanged。
6. 对话过程中只描述动作，不输出 JSON 或最终结论。
7. 不要修改任何文件。
8. 对可能导致json解析失败的特殊字符（如引号、反斜杠）进行适当转义，确保最终输出的 JSON 格式正确。

最终只输出严格 JSON（单个 \`\`\`json 代码块），schema 如下：
{
  "commits": [
    {
      "sha": "完整 sha",
      "label": "改进 | 重构 | 修复 | 性能 | 测试 | 文档 | 依赖 | 构建 | 样式 | 其他",
      "reason": "中文简短依据",
      "evidenceFiles": ["path/a.ts", "path/b.ts"]
    }
  ]
}
`;

export async function analyzeCommitChanges(opts: AnalyzeCommitOptions): Promise<AnalyzeCommitResult> {
  if (opts.commits.length === 0) {
    return {
      labels: [],
      tokenUsage: 0,
      costUsdCents: 0,
      rawText: "",
    };
  }

  const payload = {
    commits: opts.commits,
  };

  const result = await runAgent({
    prompt:
      "请基于以下提交差异数据完成标签分类，注意必须主要依据 diff hunk 而不是 message。\n\n" +
      JSON.stringify(payload),
    systemPrompt: SYSTEM_PROMPT,
    projectId: opts.projectId,
    allowWrite: false,
    maxTurns: 18,
    persistSession: true,
    onEvent: opts.onEvent,
    signal: opts.signal,
  });

  let finalResult = result;
  let finalParsed = extractJson(finalResult.finalText);
  let totalTokenUsage = result.tokenUsage;
  let totalCostUsdCents = result.costUsdCents;

  if (!finalParsed) {
    await opts.onEvent?.({
      kind: "assistant_text",
      content: "提交分析结果暂不可解析，正在基于当前会话重试生成严格 JSON。",
    });

    const retry1 = await runAgent({
      prompt:
        "上一轮输出不完整。请基于当前会话上下文继续，只补全并输出严格 JSON，不要解释。",
      systemPrompt: SYSTEM_PROMPT,
      projectId: opts.projectId,
      allowWrite: false,
      maxTurns: 8,
      persistSession: true,
      resumeSessionId: finalResult.sessionId,
      onEvent: opts.onEvent,
      signal: opts.signal,
    });

    finalResult = retry1;
    finalParsed = extractJson(finalResult.finalText);
    totalTokenUsage += retry1.tokenUsage;
    totalCostUsdCents += retry1.costUsdCents;
  }

  if (!finalParsed) {
    await opts.onEvent?.({
      kind: "assistant_text",
      content: "提交分析仍不可解析，正在进行最后一次严格 JSON 重试。",
    });

    const retry2 = await runAgent({
      prompt:
        "只输出严格 JSON，不要任何解释、不要 markdown 代码块外文本、不要省略字段。",
      systemPrompt: SYSTEM_PROMPT,
      projectId: opts.projectId,
      allowWrite: false,
      maxTurns: 8,
      persistSession: true,
      resumeSessionId: finalResult.sessionId,
      onEvent: opts.onEvent,
      signal: opts.signal,
    });

    finalResult = retry2;
    finalParsed = extractJson(finalResult.finalText);
    totalTokenUsage += retry2.tokenUsage;
    totalCostUsdCents += retry2.costUsdCents;
  }

  if (!finalParsed) {
    const err = new Error(
      "提交分析 agent 未返回可解析的 JSON。原始输出片段：\n" + finalResult.finalText.slice(0, 800)
    );
    (err as Error & { rawOutput?: string }).rawOutput = finalResult.finalText;
    throw err;
  }

  const safe = CommitAnalysisSchema.safeParse(finalParsed);
  if (!safe.success) {
    const issues = safe.error.issues
      .map((i) => `· ${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("\n");
    const err = new Error(
      `提交分析 JSON 不符合 schema：\n${issues}\n\n原始 JSON：\n${JSON.stringify(finalParsed, null, 2).slice(0, 1500)}`
    );
    (err as Error & { rawOutput?: string; rawJson?: unknown }).rawOutput = finalResult.finalText;
    (err as Error & { rawJson?: unknown }).rawJson = finalParsed;
    throw err;
  }

  return {
    labels: safe.data.commits,
    tokenUsage: totalTokenUsage,
    costUsdCents: totalCostUsdCents,
    rawText: finalResult.finalText,
  };
}
