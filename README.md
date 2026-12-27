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

共享一个 HTTPS MCP 地址，每位成员用自己的 Google 账号授权。Codex 用户可以直接在项目的 `.codex/config.toml` 中添加下面的配置，并将域名替换为团队实例。

```toml
[mcp_servers.artifact-board]
url = "https://board.example.org/mcp"
```

在受信任的项目中运行 `codex mcp login artifact-board`，在浏览器核对当前账号和本机回调地址，选择「允许连接」。已有个人令牌配置的用户，切换前先移除该服务的 `bearer_token_env_var` 或固定 Authorization 请求头。

要同时安装两个 Skill，在源码目录用 Python 3.11+ 执行 `python3 scripts/plugin.py`，再在业务仓库中运行生成的安装包。详见[安装说明](docs/plugin.md)。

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

- `npm run verify` 串联构建、前端测试、成员测试、本地 D1、OAuth、端到端和插件校验。
- `npm --prefix web test` 在 Node.js 中验证协作规则、演示数据隔离和卡片交互。
- `npm run test:members` 使用 Node.js 22.13+ 内置 SQLite 和模拟 Google 回调验证身份与白名单。
- `npm run test:oauth` 对本地演示服务测试浏览器授权、令牌刷新和独立断开连接。
- `npm run test:e2e` 通过真实 MCP 客户端和 HTTP 请求创建测试数据，检查成员身份、并发写入、发布、回滚和核验。
- `npm run build` 执行前端类型检查、构建和 Wrangler 打包预演。
- 运行测试或写入示例前，请核对 `ARTIFACT_URL` 和 `ARTIFACT_TOKEN`。默认值为本机地址和 `local-demo-token`。请勿指向生产环境。

## 代码维护入口

| 要修改的行为 | 入口 | 验证重点 |
| --- | --- | --- |
| HTTP 与 MCP 能执行哪些操作 | `src/board-service.js` 组装能力，`src/board-api.js` 和 `src/mcp.js` 处理各自的协议 | MCP 只能通过 `save_draft` 写入看板文档，不能发布或回滚 |
| 草稿、发布、回执、批注和附件 | `src/domain/` 按业务拆分，`src/core/storage.js` 管理写入守卫与事件 | 保留 D1 批处理的语句顺序，后续语句依赖前一条的写入结果 |
| 签署资格、回执有效期、理解标记和签收统计 | `src/shared/` 由 Worker、网页和演示数据共用 | 切换版本时重新判断回执，只统计未解决的根批注，Agent 上下文独立存取 |
| 网页加载、轮询和操作 | `web/src/app/` 管理会话与操作，`web/src/api/client.ts` 选择真实或演示客户端 | 演示模式不提供账号管理能力，切换看板时丢弃过期请求 |
| 卡片编辑器及样式 | `web/src/components/cards/CardPopover.tsx` 和 `useCardPopover.ts`，样式由 `web/src/styles/index.css` 按顺序引入 | 三种编辑器共用定位、关闭和错误展示，各自保留表单内容 |

## 让 Agent 准备交付

将支持 Streamable HTTP 的 MCP 客户端连接至 `http://127.0.0.1:19486/mcp`。本地演示可使用 `Authorization: Bearer local-demo-token`。先读取 `artifact://catalog` 获取文档结构，再通过 `save_draft` 保存草稿、`get_board` 回读，面向接手 Agent 的执行细节可通过 `save_agent_context` 与 `get_agent_context` 读写，正式版本由成员在网页端确认发布。[MCP 工具与权限](docs/mcp.md) 列出全部 11 个工具。

仓库附带两个可配合使用的 Skills。

- [artifact-board-init](.agents/skills/artifact-board-init/SKILL.md) 记录个人沟通偏好，支持跳过与后续更新。资料保存在本机的 `~/.config/artifact-board/projects/<路径摘要>/`。脚本使用 Python 和 PyYAML，也可以直接编辑 YAML。
- [artifact-board](.agents/skills/artifact-board/SKILL.md) 对齐读者、内容与预期行动，按授权创建或更新草稿。V2 将沟通方向写在摘要中，实际访问权限由服务端独立控制。

示例请求如下。

> 给客户评审准备一份数据同步验收看板。放入对账报告和延迟实测，说明还需要运维提供哪些记录。先保存草稿。

## 部署

`wrangler.jsonc` 内的全零数据库 ID 是占位符。部署前在自己的 Cloudflare 账号创建 D1 数据库，填入对应名称和 ID，并选择可用的 Worker 名称。执行 `npx wrangler kv namespace create artifact-board-oauth`，将返回的 ID 填入 `OAUTH_KV`。生产环境建议将 `vars.OAUTH_ISSUER` 固定为本实例 HTTPS 源地址，不含路径或结尾斜杠。部署配置已将 `web/dist` 绑定为静态资源。

```sh
npm run build:web
npm run db:remote
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put SESSION_SECRET
npx wrangler secret put ALLOWED_EMAILS
npm run deploy
```

一个部署实例就是一个工作区。配置 Google OAuth 回调地址为 `https://你的域名/auth/google/callback`，使用独立随机值作为 `SESSION_SECRET`。`ALLOWED_EMAILS` 接受邮箱或以 @ 开头的域名，多个条目用逗号分隔，例如 `alice@example.org,@team.example.org`。留空时拒绝登录。仅在本机回环地址使用 `LOCAL_DEMO=true`。

首次登录后自动加入成员目录。所有成员都能查看和编辑全部草稿、发布、回滚和提交本人回执。在顶部「成员」中查看个人连接并逐个断开。每次授权有效期为 30 天。旧客户端仍可通过个人令牌接入。通过 `whoami` 核对当前成员，通过 `list_members` 查找负责人和签署人。

**升级注意** 先核对允许获得全工作区读写权限的人员，将其写入新的 `ALLOWED_EMAILS`。未设置 `ALLOWED_EMAILS` 时沿用 `ALLOWED_OWNER_EMAILS`。显式设为空字符串会拒绝所有登录。其他旧角色名单和工作区主令牌不再使用。迁移 0004 会删除分享授权表，旧分享链接和凭证失效。升级后需重新登录。历史署名保留，旧版姓名签署位默认锁定。迁移 0005 后，实例维护者可核对 Google 成员 ID 并在 `ap_members.alias` 设置唯一工作别名，精确匹配的旧签署位随即生效，无需修改历史版本。仅变更 Google 显示名不会获得旧签署位。指定签署人后，只有名单内的成员能提交本人回执。未指定签署人的条款对所有成员开放。

## 协议与示例

- [V2 完整契约](docs/contract-v2.md) · [数据模型](docs/data-model.md) · [HTTP API 与 A2UI 视图](docs/api-contract.md)
- [核心平台交付](examples/q2-platform-delivery.json) · [数据同步验收](examples/data-sync-acceptance.json)

## License

[MIT + NO CLAUDE (MITNC-1.0)](LICENSE) · `LicenseRef-MITNC-1.0`

This project is source-available. The license excludes specific parties as defined in Section 2. See the [upstream license project](https://github.com/the-shop/mitnc) and the full license text before reuse. Third-party dependencies retain their own licenses.
