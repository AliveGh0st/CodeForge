# CodeForge

> Vibe Coding 时代的 AI 原生项目管理平台 · 基于 Claude Agent SDK

CodeForge 把一个 Git 仓库接入本地 Web 应用后，让 Claude 在后台自动分析代码、生成项目概览与可视化图表、拆解开发目标，最终在传统 PM 工具（Kanban、任务、里程碑）的基础上提供 AI 原生的开发工作流。

## MVP 功能

- **Git 仓库接入**：输入 URL → 本地 clone → 索引文件和 commits
- **AI 代码库分析**：Claude Agent 自动阅读关键文件，生成：
  - 一句话描述 + 架构摘要
  - 技术栈识别
  - 语言分布饼图
  - 关键目录 / 入口文件
  - 建议的下一步开发方向
- **AI 目标拆解**：创建开发目标（Goal）→ 结合代码库实际情况生成该目标下的层级任务树
- **任务管理**：列表视图 + 看板（Kanban，支持拖拽）
- **实时进度**：Agent 运行日志通过 SSE 流式推送到浏览器
- **运行历史**：记录每次 Agent 调用的 token 消耗和成本

## 概念模型（Goals）

- **开发目标（Goal）**：Goals 页面展示的顶层实体，通常对应一个里程碑或一项较完整的功能交付。
- **任务树（步骤）**：每个 Goal 的详情页中由 AI 生成的执行分解，包含任务与子任务（层级步骤）。
- **关系**：一个 Goal 对应一棵任务树；任务树用于指导该 Goal 的实现路径，不是并列的第二套顶层任务系统。

## 完整路线图

- **Phase 2** — 传统 PM 补齐：甘特、燃尽、迭代、评论、时间跟踪
- **Phase 3** — Git/DevOps：GitHub/GitLab 集成、PR 关联、CI/CD 状态、自动 changelog
- **Phase 4** — Vibe Coding AI：自然语言查询、spec-driven、AI 代码审查、风险预测、多 Agent 执行、Vibe Score
- **Phase 5** — 团队协作：NextAuth、角色权限、实时协作、通知

## 技术栈

- **前端**：Next.js 15 (App Router) + React 19 + TypeScript + Tailwind + shadcn/ui 风格
- **可视化**：Recharts + @dnd-kit
- **后端**：Next.js Server Actions + Route Handlers + SSE
- **数据库**：SQLite (better-sqlite3) + Drizzle ORM
- **AI**：`@anthropic-ai/claude-agent-sdk`（服务端调用）
- **Git**：simple-git

## 开始使用

### 1. 环境要求

- Node.js 18+
- Git（系统 PATH 中可用）
- 一个 Anthropic API Key（[申请地址](https://console.anthropic.com/)）

### 2. 安装

```bash
npm install --legacy-peer-deps
```

### 3. 初始化数据库

首次启动会自动执行 Drizzle migrations，但也可以手动跑一次：

```bash
npm run db:push
```

### 4. 配置 API Key

两种方式（任选其一）：

**A) 通过 UI**：启动应用后到 `/settings` 页面填写

**B) 通过环境变量**：复制 `.env.local.example` 为 `.env.local`，填入：

```env
ANTHROPIC_API_KEY=sk-ant-...
```

### 5. 启动

```bash
npm run dev
```

浏览器访问 [http://localhost:3000](http://localhost:3000)

## 使用流程

1. 在 `/settings` 填入 Anthropic API Key（如果没通过 env 配置）→ 点击「测试连接」
2. 点击「新建项目」，输入任意公开 Git URL（建议先用小仓库，比如 `https://github.com/sindresorhus/is-odd`）
3. 等待 clone + AI 分析完成（通常 30s~2min）
4. 查看 Overview 页的图表和分析摘要
5. 切到 Goals 页，点「创建开发目标」，输入一个目标（比如「添加单元测试」）
6. 进入某个 Goal 详情页，查看「开发目标概览」与该 Goal 的任务树
7. 切到 Kanban 页，拖拽任务改变状态

## 目录结构

```
.
├── app/                    # Next.js App Router
│   ├── page.tsx            # 项目仪表盘
│   ├── settings/           # 全局设置
│   ├── projects/           # 项目相关页面
│   ├── actions/            # Server Actions
│   └── api/                # Route Handlers (SSE)
├── components/
│   ├── ui/                 # shadcn/ui 组件
│   ├── charts/             # Recharts 封装
│   ├── agent/              # Agent 运行 UI
│   └── project/            # 项目专属组件
├── lib/
│   ├── db/                 # Drizzle schema / queries / migrations
│   ├── agents/             # Claude Agent SDK 封装
│   ├── git/                # simple-git 封装
│   ├── jobs/               # SQLite 任务队列 + worker
│   └── crypto.ts           # API Key 加密
├── instrumentation.ts      # Next.js 启动钩子（启动 worker）
└── .codeforge/             # 运行时数据 (gitignored)
    ├── codeforge.db        # SQLite
    └── repos/              # clone 的代码仓库
```

## 运行时数据

- 所有数据默认放在 `.codeforge/` 目录下，可以通过 `CODEFORGE_DATA_DIR` 环境变量自定义
- API Key 使用 AES-256-GCM 加密存在 SQLite 的 `settings` 表
- 如需更高安全性，可以自行设置 `CODEFORGE_ENCRYPTION_KEY=...` 作为独立的 master key（可选）

## Windows 注意事项

- 需要系统 PATH 中有 `git` 命令
- 仓库 clone 路径可能包含反斜杠，代码内部统一用 POSIX 风格
- `better-sqlite3` 是原生模块，安装时会编译；失败可加 `--build-from-source`

## License

MIT
