# Artifact Board

A shared workspace for people and agents to agree on a task, deliver work and verify the result. Use the React UI, MCP tools or HTTP API against the same versioned board.

Artifact Board 让人和 Agent 围绕同一份交付物协作。每个看板对应一项任务。发起人写清给谁看、交付哪些内容、希望对方做什么。接收人可以批注、核验结果，也可以对具体版本给出具名回执。

例如，数据同步项目的验收条件是延迟小于 5 分钟。实测峰值达到 6 分钟时，读者可以直接查看证据、要求修改，在下一版重新确认。前一版的认可不会自动变成新版的认可。

| 卡片 | 回答的问题 |
| --- | --- |
| Agreement · 约定 | 双方同意什么，按什么标准验收？ |
| Action · 行动 | 谁负责，何时完成，依赖什么？ |
| Deliverable · 交付 | 提交了哪些材料，这一版改了什么？ |
| Verification · 核验 | 实际结果与预期相符吗，证据在哪里？ |

## 安装到业务仓库

[下载仓库插件](https://github.com/DengNaichen/artifact-board/releases/download/plugin-v0.1.0/artifact-board-plugin-0.1.0.zip) · [安装说明与客户端覆盖范围](docs/plugin.md)

使用 Python 3.11+ 在目标 Git 仓库根目录执行安装包。默认生成 Codex 仓库插件、Gemini CLI 和 Kiro 工作区配置。多人使用时将示例地址替换为团队服务地址，每位成员在本机提供自己的 `ARTIFACT_BOARD_TOKEN`。

```sh
python3 ~/Downloads/artifact-board-plugin-0.1.0.zip --url https://board.example.org/mcp
```

## 先体验界面

使用 Node.js 22+ 和 npm。在项目根目录运行以下命令。

```sh
npm --prefix web ci
npm --prefix web run dev
```

打开 [演示看板](http://127.0.0.1:19510/?demo=1)。演示模式使用浏览器中的示例数据，无需配置 Cloudflare 或 MCP。

## 本地运行完整服务

后端运行于 Cloudflare Workers，使用 D1 存储数据。以下命令在本机运行模拟环境。

```sh
npm ci
npm --prefix web ci
npm run build:web
npm run db:local
npm run dev -- --port 19486 --ip 127.0.0.1
```

在第二个终端运行 `npm run seed:local`，然后打开 [本地看板](http://127.0.0.1:19486/)。每次执行都会创建两份带有批注、回执和实测记录的示例。

- `npm run test:e2e` 通过真实 MCP 客户端和 HTTP 请求创建测试数据，检查权限、并发写入、发布、回滚和核验。
- `npm run build` 执行前端类型检查、构建和 Wrangler 打包预演。
- 运行测试或写入示例前，请核对 `ARTIFACT_URL` 和 `ARTIFACT_TOKEN`。默认值为本机地址和 `local-demo-token`。请勿指向生产环境。

## 让 Agent 准备交付

将支持 Streamable HTTP 的 MCP 客户端连接至 `http://127.0.0.1:19486/mcp`。本地演示可使用 `Authorization: Bearer local-demo-token`。先读取 `artifact://catalog` 获取文档结构，再通过 `save_draft` 保存草稿、`get_board` 回读、`publish` 发布版本。[MCP 工具与权限](docs/mcp.md) 列出全部 7 个工具。

仓库附带两个可配合使用的 Skills。

- [artifact-board-init](.agents/skills/artifact-board-init/SKILL.md) 引导填写默认署名和沟通偏好，支持跳过与后续更新。资料保存在本机的 `~/.config/artifact-board/projects/<路径摘要>/`。脚本使用 Python 和 PyYAML，也可以直接编辑 YAML。
- [artifact-board](.agents/skills/artifact-board/SKILL.md) 对齐读者、内容与预期行动，按授权创建草稿或发布。V2 将沟通方向写在摘要中，实际访问权限由服务端独立控制。

示例请求如下。

> 给客户评审准备一份数据同步验收看板。放入对账报告和延迟实测，说明还需要运维提供哪些记录。先保存草稿。

## 部署

`wrangler.jsonc` 内的全零数据库 ID 是占位符。部署前在自己的 Cloudflare 账号创建 D1 数据库，填入对应名称和 ID，并选择可用的 Worker 名称。部署配置已将 `web/dist` 绑定为静态资源。

```sh
npm run build:web
npm run db:remote
npx wrangler secret put WORKSPACE_TOKEN
npm run deploy
```

仅在本机回环地址使用 `LOCAL_DEMO=true`，该模式允许本地请求以所有者身份操作。生产环境请保持关闭，将工作区令牌作为 secret 管理。分享链接和 MCP 分享凭证限定于单个看板与角色。撤销后，后续请求会被拒绝。

## 协议与示例

- [V2 完整契约](docs/contract-v2.md) · [数据模型](docs/data-model.md) · [HTTP API 与 A2UI 视图](docs/api-contract.md)
- [核心平台交付](examples/q2-platform-delivery.json) · [数据同步验收](examples/data-sync-acceptance.json)

## License

[MIT + NO CLAUDE (MITNC-1.0)](LICENSE) · `LicenseRef-MITNC-1.0`

This project is source-available. The license excludes specific parties as defined in Section 2. See the [upstream license project](https://github.com/the-shop/mitnc) and the full license text before reuse. Third-party dependencies retain their own licenses.
