import "server-only";
import { z } from "zod";
import { runAgent, extractJson, type AgentEvent } from "./client";

export const TaskNodeSchema: z.ZodType<TaskNode, z.ZodTypeDef, unknown> = z.lazy(() =>
  z.object({
    title: z.string(),
    description: z.string().default(""),
    priority: z.enum(["low", "medium", "high", "urgent"]).default("medium"),
    estimateHours: z.number().nullish().transform((v) => v ?? null),
    labels: z.array(z.string()).default([]),
    children: z.array(TaskNodeSchema).default([]),
  })
);

export interface TaskNode {
  title: string;
  description: string;
  priority: "low" | "medium" | "high" | "urgent";
  estimateHours: number | null;
  labels: string[];
  children: TaskNode[];
}

export const DecomposeResultSchema = z.object({
  title: z.string().default(""),
  summary: z.string().default(""),
  taskDescription: z.string().default(""),
  executionSteps: z
    .array(
      z.object({
        title: z.string(),
        detail: z.string(),
      })
    )
    .default([]),
  stepGraphMermaid: z.string().default(""),
  stepGraphNodeColors: z.record(z.string()).default({}),
  tasks: z.array(TaskNodeSchema).default([]),
});

export type DecomposeResult = z.infer<typeof DecomposeResultSchema>;

const SYSTEM_PROMPT = `你是 CodeForge 的任务拆解 agent。用户会给你一个项目目标（或下一版本里程碑），你需要结合当前代码仓库的实际情况，把目标拆解为可执行的开发任务。

工作流程：
1. 用 Read / Glob / Grep 快速了解仓库结构、已有的实现
2. 根据实际情况，把目标拆成 3~8 个一级任务，必须明显是多任务；如果目标复杂，优先拆成并行、依赖、验证、收尾等多个一级任务
3. 复杂任务再拆成 2~5 个子任务（children）
4. 每个任务必须是「明天就能开始做」的粒度，标题动词开头，描述说明 how
5. 优先级：阻塞其他任务的标 urgent/high，其他 medium/low
6. 只能访问当前 cwd 仓库内的文件；不要读取或引用 cwd 之外的绝对路径
7. 所有自然语言输出（包括中间对话、summary、任务标题与描述）默认使用简体中文；仅路径、命令、代码符号可保留英文
8. 对话过程中只描述当前动作，不要输出最终答案、JSON、代码块或分点总结；例如“正在梳理现有任务树”“正在检查依赖关系”
9. 不要输出你无法从代码库观察到的猜测性任务（比如"也许应该加 x"）
10. 不要修改任何文件

最终输出**严格的 JSON**，放在单个 \`\`\`json 代码块中：

{
  "title": "本次拆解任务的总标题（字符串，必填，不是子任务标题）",
  "summary": "1-2 句话总结拆解思路",
  "taskDescription": "对本次任务拆解的完整说明，包含总体目标、分层策略和执行顺序",
  "executionSteps": [
    {
      "title": "步骤标题（动词开头）",
      "detail": "该步骤做什么、为什么这么做、落在哪些目录或文件"
    }
  ],
  "stepGraphMermaid": "graph TD\\n  目标[目标] --> 步骤1[步骤1] --> 步骤2[步骤2]",
  "stepGraphNodeColors": {
    "目标": "#60a5fa",
    "步骤1": "#34d399",
    "步骤2": "#f59e0b"
  },
  "tasks": [
    {
      "title": "动词开头的任务标题",
      "description": "详细说明为什么做、怎么做、涉及哪些文件",
      "priority": "low" | "medium" | "high" | "urgent",
      "estimateHours": 4,  // 或 null
      "labels": ["backend", "auth"],
      "children": [
        { "title": "...", "description": "...", "priority": "...", "estimateHours": 2, "labels": [], "children": [] }
      ]
    }
  ]
}

额外要求：
- title 必须存在，且要作为整次拆解任务的总标题使用；不要把 tasks 数组里的任一子任务标题误写成 title，也不要写成“未命名拆解任务”。
- taskDescription 至少 120 个中文字符，内容要具体。
- executionSteps 至少 4 步，每一步都要有 detail，禁止空泛描述。
- stepGraphMermaid 必须是可渲染的 Mermaid 流程图（graph TD 或 graph LR），节点文案使用中文。
- stepGraphNodeColors 必须返回非空对象：key 为 Mermaid 节点中的显示文本（不是节点 ID），value 为颜色字符串（推荐十六进制）。
- stepGraphNodeColors 至少覆盖 5 个节点，并且必须包含“目标”和每个执行步骤节点。
- 例：mermaid 写了 S1[初始化仓库]，则 stepGraphNodeColors 的 key 应为 "初始化仓库" 而非 "S1"。`;

export interface DecomposeOptions {
  projectId: string;
  goal: string;
  onEvent?: (e: AgentEvent) => void | Promise<void>;
  signal?: AbortSignal;
}

export interface DecomposeAgentResult {
  result: DecomposeResult;
  tokenUsage: number;
  costUsdCents: number;
  rawText: string;
}

export async function decomposeTasks(opts: DecomposeOptions): Promise<DecomposeAgentResult> {
  const result = await runAgent({
    prompt: `项目目标：\n\n${opts.goal}\n\n请按系统提示的 schema 输出任务树 JSON。`,
    systemPrompt: SYSTEM_PROMPT,
    projectId: opts.projectId,
    allowWrite: false,
    maxTurns: 20,
    persistSession: true,
    onEvent: opts.onEvent,
    signal: opts.signal,
  });

  const parsed = extractJson(result.finalText);
  const finalResult =
    parsed || !result.sessionId
      ? result
      : await runAgent({
          prompt:
            "上一轮输出不完整。请基于当前会话上下文继续，只补全并输出严格 JSON，不要重新拆解，不要解释。",
          systemPrompt: SYSTEM_PROMPT,
          projectId: opts.projectId,
          allowWrite: false,
          maxTurns: 10,
          persistSession: true,
          resumeSessionId: result.sessionId,
          onEvent: opts.onEvent,
          signal: opts.signal,
        });

  const finalParsed = extractJson(finalResult.finalText);
  if (!finalParsed) {
    const err = new Error(
      "agent 未返回可解析的 JSON。原始输出片段：\n" + finalResult.finalText.slice(0, 800)
    );
    (err as Error & { rawOutput?: string }).rawOutput = finalResult.finalText;
    throw err;
  }
  const safe = DecomposeResultSchema.safeParse(finalParsed);
  if (!safe.success) {
    const issues = safe.error.issues
      .map((i) => `· ${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("\n");
    const err = new Error(
      `拆解任务返回的 JSON 不符合 schema：\n${issues}\n\n原始 JSON：\n${JSON.stringify(finalParsed, null, 2).slice(0, 1500)}`
    );
    (err as Error & { rawOutput?: string; rawJson?: unknown }).rawOutput = finalResult.finalText;
    (err as Error & { rawJson?: unknown }).rawJson = finalParsed;
    throw err;
  }

  let data = safe.data;
  if (data.tasks.length < 3 && finalResult.sessionId) {
    const retry = await runAgent({
      prompt:
        "上一轮只拆出了过少的一级任务。请基于当前会话上下文继续，只补全并输出严格 JSON，不要重新拆解，不要解释。必须把一级任务补充到至少 3 个，并保持当前任务方向一致。",
      systemPrompt: SYSTEM_PROMPT,
      projectId: opts.projectId,
      allowWrite: false,
      maxTurns: 10,
      persistSession: true,
      resumeSessionId: finalResult.sessionId,
      onEvent: opts.onEvent,
      signal: opts.signal,
    });
    const retryParsed = extractJson(retry.finalText);
    const retrySafe = retryParsed ? DecomposeResultSchema.safeParse(retryParsed) : null;
    if (retrySafe?.success && retrySafe.data.tasks.length >= 3) {
      data = retrySafe.data;
    } else {
      const err = new Error(
        `拆解任务返回的一级任务数量过少：${data.tasks.length} 个。请重新拆解并确保至少 3 个一级任务。`
      );
      (err as Error & { rawOutput?: string; rawJson?: unknown }).rawOutput = retry.finalText;
      (err as Error & { rawJson?: unknown }).rawJson = retryParsed ?? finalParsed;
      throw err;
    }
  }

  return {
    result: data,
    tokenUsage: result.tokenUsage + (finalResult === result ? 0 : finalResult.tokenUsage),
    costUsdCents: result.costUsdCents + (finalResult === result ? 0 : finalResult.costUsdCents),
    rawText: finalResult.finalText,
  };
}
