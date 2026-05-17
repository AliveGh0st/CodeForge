import "server-only";
import { z } from "zod";
import { runAgent, extractJson, type AgentEvent } from "./client";
import { walkAndIndexFiles, type LanguageStat } from "../git/client";

const DEFAULT_COMPONENT_GRAPH = {
  summary: "",
  mermaid: "graph TD\n  仓库[代码仓库] --> 源码[源码目录]",
  nodeColors: {},
} as {
  summary: string;
  mermaid: string;
  nodeColors: Record<string, string>;
};

const DEFAULT_MAIN_FLOW_GRAPH = {
  summary: "",
  mermaid: "graph LR\n  起点[项目创建] --> 过程[主流程]",
  nodeColors: {},
} as {
  summary: string;
  mermaid: string;
  nodeColors: Record<string, string>;
};

export const OverviewSchema = z.object({
  name: z.string().default("未命名项目"),
  oneLineDescription: z.string().default(""),
  projectOverview: z.string().default(""),
  primaryLanguages: z.array(z.string()).default([]),
  techStack: z
    .array(
      z.object({
        category: z.string().default("其他"),
        items: z.array(z.string()).default([]),
      })
    )
    .default([]),
  architectureSummary: z.string().default(""),
  keyFolders: z
    .array(
      z.object({
        path: z.string().default(""),
        purpose: z.string().default(""),
      })
    )
    .default([]),
  entryPoints: z.array(z.string()).default([]),
  buildRunInstructions: z.string().nullish(),
  notableFiles: z.array(z.string()).default([]),
  componentGraph: z
    .object({
      summary: z.string().default(""),
      mermaid: z.string().default(DEFAULT_COMPONENT_GRAPH.mermaid),
      nodeColors: z.record(z.string()).default({}),
    })
    .default(DEFAULT_COMPONENT_GRAPH),
  mainFlowGraph: z
    .object({
      summary: z.string().default(""),
      mermaid: z.string().default(DEFAULT_MAIN_FLOW_GRAPH.mermaid),
      nodeColors: z.record(z.string()).default({}),
    })
    .default(DEFAULT_MAIN_FLOW_GRAPH),
  suggestedNextSteps: z.array(z.string()).default([]),
});

export type CodebaseOverview = z.infer<typeof OverviewSchema>;

const SYSTEM_PROMPT = `你是 CodeForge 的代码库分析 agent。你的任务是分析一个代码仓库，产出结构化的项目概览。

工作流程：
1. 使用 Glob / Read / Grep 工具探索 cwd 下的项目
2. 优先查看：README、package.json / pyproject.toml / go.mod / Cargo.toml 等清单文件、主要源码入口、CI 配置
3. 对深层目录仅抽样阅读代表性文件
4. 只能访问当前 cwd 仓库内的文件；不要读取或引用 cwd 之外的绝对路径
5. 所有自然语言输出（包括中间对话、summary、overview、图节点标签）默认使用简体中文；仅路径、命令、代码符号可保留英文
6. 对话过程中只描述当前动作，不要输出最终答案、JSON、代码块或分点总结；例如“正在读取 README”“正在整理项目结构”
7. 不要修改任何文件
8. 最终输出**严格的 JSON**，放在单个 \`\`\`json 代码块中，不要任何额外解释,对可能导致json解析失败的特殊字符（如引号、反斜杠）进行适当转义，确保最终输出的 JSON 格式正确。
9. **所有字段都必须出现**；不知道的字段填空字符串/空数组/false/0，不要省略也不要用 null（除了 buildRunInstructions 可以为 null）

输出 Schema（所有字段必须出现）：
{
  "name": "项目名（字符串，必填）",
  "oneLineDescription": "用一句话描述这个项目做什么（字符串，必填）",
  "projectOverview": "写成 2-3 段（每段 2-4 句）的详细简介，至少覆盖：项目目标与问题域、核心能力与关键流程、典型使用方式与当前边界（字符串，必填）",
  "primaryLanguages": ["TypeScript", "Python"],
  "techStack": [
    { "category": "前端", "items": ["Next.js 15", "React 19"] },
    { "category": "后端", "items": [] }
  ],
  "architectureSummary": "2-4 句话总结架构（字符串，必填）",
  "keyFolders": [{ "path": "src/", "purpose": "核心源码" }],
  "entryPoints": ["src/index.ts"],
  "buildRunInstructions": "简要说明如何 build/run，或 null",
  "notableFiles": ["3-6 个值得关注的文件"],
  "componentGraph": {
    "summary": "1-2 句话说明图中关键关系",
    "mermaid": "graph TD\n  界面层[Web界面] --> 动作层[服务端动作]\n  动作层 --> 数据层[(SQLite数据库)]",
    "nodeColors": {
      "Web界面": "#dbeafe",
      "服务端动作": "#dcfce7",
      "SQLite数据库": "#fee2e2"
    }
  },
  "mainFlowGraph": {
    "summary": "1-2 句话说明项目的主流程链路与阶段衔接",
    "mermaid": "graph LR\n  A[项目创建] --> B[克隆仓库]\n  B --> C[索引文件与提交]\n  C --> D[并行分析]\n  D --> E[合并结果]\n  E --> F[前端展示]",
    "nodeColors": {
      "项目创建": "#e0f2fe",
      "克隆仓库": "#dcfce7",
      "索引文件与提交": "#fef3c7",
      "并行分析": "#ede9fe",
      "合并结果": "#ffe4e6",
      "前端展示": "#dbeafe"
    }
  },
  "suggestedNextSteps": ["3-5 个建议的开发方向，简短陈述"]
}

组件图约束：
- mermaid 必须是可渲染的 flowchart（graph TD）字符串，不要 markdown 代码块。
- 节点数量控制在 8-18 个，聚焦主要模块，避免把所有文件都画进去。
- 节点名、子图名、关系注释务必尽量使用中文（可夹带少量路径/英文术语）。
- 边表示调用/依赖/数据流；优先突出主流程，不要画成“全量文件清单”。
- nodeColors 必须返回非空对象：key 为方括号/圆括号中的**显示文本**（不是节点 ID），value 为颜色字符串（推荐十六进制），至少覆盖 6 个节点。
  例：mermaid 写了 界面层[Web界面]，则 nodeColors 的 key 应为 "Web界面" 而非 "界面层"。

主流程链路图约束：
- mainFlowGraph 用于描述项目从输入到输出的主链路，优先覆盖创建/同步/分析/汇总/展示这些阶段。
- 节点数控制在 6-10 个，必须是业务阶段，不要画成目录结构。
- 主流程链路图方向优先使用横向（graph LR）。
- nodeColors 同样使用显示文本作为 key，至少覆盖 6 个节点。

对话输出约束：
- 只使用中文来对你下一步的动作进行描述，例如“接下来我将要...”“我下一步要...”，最终动作不需要描述，只需要输出 JSON。`;

type GraphValidationIssue = {
  field: "componentGraph" | "mainFlowGraph";
  reasons: string[];
};

function validateGraphFields(
  field: "componentGraph" | "mainFlowGraph",
  graph: {
    mermaid?: string;
    nodeColors?: Record<string, string>;
  } | undefined,
): string[] {
  const issues: string[] = [];
  const mermaid = graph?.mermaid?.trim() ?? "";
  const nodeColors = graph?.nodeColors ?? {};
  const colorCount = Object.keys(nodeColors).length;

  if (!mermaid) {
    issues.push("mermaid 为空");
  } else {
    if (!/^(graph|flowchart)\s+(TD|LR)\b/i.test(mermaid)) {
      issues.push("mermaid 不是合法的流程图声明（应以 graph TD/LR 或 flowchart TD/LR 开头）");
    }
    if (!/-->|-.->|==>|---/.test(mermaid)) {
      issues.push("mermaid 没有可见连线，疑似图未正确生成");
    }
  }

  if (colorCount === 0) {
    issues.push("nodeColors 为空");
  } else if (colorCount < 6) {
    issues.push(`nodeColors 覆盖不足（当前 ${colorCount} 个，至少需要 6 个）`);
  }

  if (field === "componentGraph" && colorCount > 0 && colorCount < 6) {
    issues.push("组件图节点颜色覆盖不足");
  }

  return issues;
}

function buildGraphRepairPrompt(issues: GraphValidationIssue[]): string {
  const lines = issues
    .map((issue) => `- ${issue.field === "componentGraph" ? "组件图" : "主流程链路图"}：${issue.reasons.join("；")}`)
    .join("\n");

  return [
    "上一轮主流程链路图或组件图生成失败，原因如下：",
    lines,
    "请基于当前会话上下文重新输出完整 JSON，只修复上述图相关字段，其他字段保持一致。",
    "请确保两个图都可渲染，mermaid 为合法流程图，nodeColors 非空，并尽量覆盖主要节点且至少 6 个。",
  ].join("\n");
}

function mergeGraphFallbacks(
  overview: CodebaseOverview,
  graphIssues: GraphValidationIssue[],
  repairedOverview?: CodebaseOverview,
): CodebaseOverview {
  const nextOverview: CodebaseOverview = {
    ...overview,
    componentGraph: { ...overview.componentGraph },
    mainFlowGraph: { ...overview.mainFlowGraph },
  };

  if (repairedOverview) {
    for (const issue of graphIssues) {
      if (issue.field === "componentGraph") {
        nextOverview.componentGraph = repairedOverview.componentGraph;
      }
      if (issue.field === "mainFlowGraph") {
        nextOverview.mainFlowGraph = repairedOverview.mainFlowGraph;
      }
    }
  }

  for (const issue of graphIssues) {
    const graph = issue.field === "componentGraph" ? nextOverview.componentGraph : nextOverview.mainFlowGraph;
    const currentIssues = validateGraphFields(issue.field, graph);
    if (currentIssues.length === 0) continue;
    if (issue.field === "componentGraph") {
      nextOverview.componentGraph = { ...DEFAULT_COMPONENT_GRAPH };
    } else {
      nextOverview.mainFlowGraph = { ...DEFAULT_MAIN_FLOW_GRAPH };
    }
  }

  return nextOverview;
}

export interface AnalyzeOptions {
  projectId: string;
  onEvent?: (e: AgentEvent) => void | Promise<void>;
  signal?: AbortSignal;
}

export interface AnalyzeResult {
  overview: CodebaseOverview;
  languageBreakdown: LanguageStat[];
  totalFiles: number;
  tokenUsage: number;
  costUsdCents: number;
  rawText: string;
}

export async function analyzeCodebase(opts: AnalyzeOptions): Promise<AnalyzeResult> {
  // Step 1: linguist 扫描获取语言分布（本地计算，不走 Claude）
  const walk = await walkAndIndexFiles(opts.projectId);

  await opts.onEvent?.({
    kind: "assistant_text",
    content: `扫描完成：${walk.totalFiles} 个文件，${walk.languages.length} 种语言`,
  });

  // Step 2: 让 Claude 阅读关键文件并生成结构化概览
  const result = await runAgent({
    prompt: "请分析当前 cwd 下的代码仓库，按系统提示的 schema 输出 JSON。",
    systemPrompt: SYSTEM_PROMPT,
    projectId: opts.projectId,
    allowWrite: false,
    maxTurns: 25,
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
            "上一轮输出不完整。请基于当前会话上下文继续，只补全并输出严格 JSON，不要重新分析，不要解释。",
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

  const safe = OverviewSchema.safeParse(finalParsed);
  if (!safe.success) {
    const issues = safe.error.issues
      .map((i) => `· ${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("\n");
    const err = new Error(
      `Claude 返回的 JSON 不符合 schema：\n${issues}\n\n原始 JSON：\n${JSON.stringify(finalParsed, null, 2).slice(0, 1500)}`
    );
    (err as Error & { rawOutput?: string; rawJson?: unknown }).rawOutput = finalResult.finalText;
    (err as Error & { rawJson?: unknown }).rawJson = finalParsed;
    throw err;
  }
  let overview = safe.data;
  let latestRawText = finalResult.finalText;
  let totalTokenUsage = result.tokenUsage + (finalResult === result ? 0 : finalResult.tokenUsage);
  let totalCostUsdCents = result.costUsdCents + (finalResult === result ? 0 : finalResult.costUsdCents);

  const graphIssues: GraphValidationIssue[] = [];
  const componentIssues = validateGraphFields("componentGraph", overview.componentGraph);
  if (componentIssues.length > 0) {
    graphIssues.push({ field: "componentGraph", reasons: componentIssues });
  }
  const mainFlowIssues = validateGraphFields("mainFlowGraph", overview.mainFlowGraph);
  if (mainFlowIssues.length > 0) {
    graphIssues.push({ field: "mainFlowGraph", reasons: mainFlowIssues });
  }

  if (graphIssues.length > 0) {
    console.log("[codebase-analyzer] graph validation failed:", JSON.stringify(graphIssues));
  }

  if (graphIssues.length > 0 && finalResult.sessionId) {
    await opts.onEvent?.({
      kind: "assistant_text",
      content: "检测到主流程链路图或组件图生成异常，正在基于当前会话重新生成。",
    });

    const graphRetry = await runAgent({
      prompt: buildGraphRepairPrompt(graphIssues),
      systemPrompt: SYSTEM_PROMPT,
      projectId: opts.projectId,
      allowWrite: false,
      maxTurns: 8,
      persistSession: true,
      resumeSessionId: finalResult.sessionId,
      onEvent: opts.onEvent,
      signal: opts.signal,
    });

    totalTokenUsage += graphRetry.tokenUsage;
    totalCostUsdCents += graphRetry.costUsdCents;

    const graphRetryParsed = extractJson(graphRetry.finalText);
    const graphRetrySafe = graphRetryParsed ? OverviewSchema.safeParse(graphRetryParsed) : null;
    if (graphRetrySafe?.success) {
      const repaired = mergeGraphFallbacks(overview, graphIssues, graphRetrySafe.data);
      const repairedIssues = [
        ...validateGraphFields("componentGraph", repaired.componentGraph),
        ...validateGraphFields("mainFlowGraph", repaired.mainFlowGraph),
      ];

      overview = repaired;
      latestRawText = graphRetry.finalText;

      if (repairedIssues.length === 0) {
        console.log("[codebase-analyzer] graph retry succeeded");
      } else {
        console.log(
          "[codebase-analyzer] graph retry still invalid, fallback applied:",
          JSON.stringify(repairedIssues)
        );
        await opts.onEvent?.({
          kind: "assistant_text",
          content: "图数据重试后仍不完整，已回退到安全默认图以保证页面可渲染。",
        });
      }
    } else {
      overview = mergeGraphFallbacks(overview, graphIssues);
      latestRawText = graphRetry.finalText || latestRawText;
      console.log(
        "[codebase-analyzer] graph retry failed to parse.",
        graphRetryParsed ? "schema validation failed" : "JSON extraction failed"
      );
      await opts.onEvent?.({
        kind: "assistant_text",
        content: "图数据重试返回格式不完整，已回退到安全默认图以保证页面可渲染。",
      });
    }
  } else if (graphIssues.length > 0) {
    overview = mergeGraphFallbacks(overview, graphIssues);
    await opts.onEvent?.({
      kind: "assistant_text",
      content: "检测到图数据异常，但当前会话不可续接，已回退到安全默认图。",
    });
  }

  return {
    overview,
    languageBreakdown: walk.languages,
    totalFiles: walk.totalFiles,
    tokenUsage: totalTokenUsage,
    costUsdCents: totalCostUsdCents,
    rawText: latestRawText,
  };
}
