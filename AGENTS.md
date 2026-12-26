<!-- repo-harness:managed -->
# AGENTS.md

本文件是 `artifact-board` 的唯一仓库级 Agent 入口（`CLAUDE.md` 与 `GEMINI.md` 为指向本文件的 symlink）。

## 多 Agent 并发两道防线

### 第一道防线：Worktree 与运行时隔离
- **唯一长期分支**：`main` 只通过 PR 修改；主 checkout 保持在干净的 `main`。
- **Worktree 统一收拢**：所有功能分支 worktree 放在 `<主 checkout>/.worktrees/<branch-slug>`，统一通过 [git-workflow](.agents/skills/git-workflow/SKILL.md) 管理：
  - 创建：`.agents/skills/git-workflow/scripts/new-worktree <type>/<short-name>`
  - 初始化：`.agents/skills/git-workflow/scripts/setup-worktree --if-needed`
  - 回收：`.agents/skills/git-workflow/scripts/finish-branch <branch> --dry-run` 核对后执行
- **运行时隔离（mode: `ports`）**：次级 worktree 由 `.agents/skills/git-workflow/scripts/worktree-runtime.mjs` 自动派生独占端口槽位与数据目录，不共享端口、不复制明文密钥。

### 第二道防线：共享契约只读 + 写路径边界 + CI 门禁
1. **Shared Contract 先冻结**：共享契约路径（`docs/api-contract.md`、`docs/contract-v2.md`、`docs/data-model.md`、`docs/mcp.md`、`migrations/**`、`src/schema.js`）在并行开发期间默认**只读**。跨模块改动若触及契约，必须先单独提 Contract PR（`AGENT_SCOPE=contracts`）合入 `main`，再解锁并行子任务。
2. **Ownership Boundaries 硬门禁**：所有权唯一事实源在 [`.agents/ownership.json`](.agents/ownership.json)（自动渲染 [`.github/CODEOWNERS`](.github/CODEOWNERS)）。并行 worker 启动时设置 `AGENT_SCOPE=<domain>`，Claude/Codex `PreToolUse` hook 与 `.githooks/pre-commit` 会机械拦截越界写入。
3. **PR 串行合流与 CI 门禁**：GitHub Actions（[`.github/workflows/ci.yml`](.github/workflows/ci.yml)）监听 `pull_request`、`merge_group` 与 `push: main`，汇总为单一必过门禁 **`CI Result`**。合并前必须保持分支与最新 `origin/main` 同步且 `CI Result` 为绿。

## 目录归属（Domains）

- `contracts`（只读契约）：`docs/api-contract.md`, `docs/contract-v2.md`, `docs/data-model.md`, `docs/mcp.md`, `migrations/**`, `src/schema.js`
- `worker`：`src/**`, `examples/**`, `wrangler.jsonc`, `package.json`, `package-lock.json`
- `web`：`web/**`
- `plugin`：`.agents/plugin.json`, `.agents/skills/artifact-board/**`, `.agents/skills/artifact-board-init/**`, `scripts/plugin.py`, `scripts/test_plugin.py`, `docs/plugin.md`
- `infra`：`.github/**`, `.githooks/**`, `.agents/**`, `.claude/**`, `.codex/**`, `.cursor/**`, `scripts/**`
- `docs`：`docs/**`, `README.md`, `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `LICENSE`

## Artifact Board 仓库红线

- **公开仓库隔离**：本仓为公开仓，`wrangler.jsonc` 必须保持全零占位 ID，禁止提交私有部署配置、真实域名、Cloudflare 资源 ID、令牌或个人账号信息。
- **不可破坏的业务不变量**：
  - MCP 服务端仅负责草稿写入（`save_draft`），正式发布只能在 Web UI 完成。
  - `ap_agent_context` 通道必须与人类回执、理解标记、脉冲统计隔离。
  - 指定签署人后仅名单成员可提交本人回执；前版认可不自动继承到改动后的新版。
  - `migrations/*.sql` 只追加新编号，禁止修改已发布的迁移文件。
- **联动修改要求**：
  - 变更 API 或看板结构时，同步更新 `src/schema.js`、`web/src/types/board.ts`、`web/src/api/demoStore.ts` 与 `docs/` 协议文档。
  - 变更数据库表结构时，同步新增迁移并更新 `docs/data-model.md`。
  - 变更对外分发的两个 Skills 时，核对 `scripts/plugin.py` 白名单并验证打包结果。
- **测试与发布纪律**：
  - 所有测试和种子脚本只允许指向本机回环地址，禁止将 `ARTIFACT_URL` 指向生产环境。
  - 禁止从脏工作区或未推送提交直接发布生产环境；生产发布必须基于已合入并推送到 `origin/main` 的干净提交。

## 常用验证命令

```sh
# 一键全量校验（公开仓安全 + harness + 构建 + 本地 D1 + members/oauth/e2e + 插件打包）
npm run verify

# 单独校验 harness 与边界
node scripts/validate-harness.mjs
node scripts/render-codeowners.mjs --check
node scripts/write-scope-guard.mjs --self-test
node scripts/check-architecture-ts.mjs
```

## 协作 Skills

- 分支、worktree 与清理：[git-workflow](.agents/skills/git-workflow/SKILL.md)
- Issue 建单、认领与关单：[github-issue](.agents/skills/github-issue/SKILL.md)
- 多 Agent 并行编排（契约先行 + Scope 锁权 + 串行合流）：[orchestration](.agents/skills/orchestration/SKILL.md)
