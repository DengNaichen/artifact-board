# MCP Streamable HTTP

## 浏览器授权

将服务地址配置为实例的 `/mcp`。Codex 用户执行 `codex mcp login artifact-board`，浏览器复用 Google 登录会话，用户核对应用名称、账号和本机回调地址后确认。应用名称由客户端提供，只有自己刚发起的请求才应授权。每个应用安装实例独立授权，连接可在「成员」中单独撤销。旧个人令牌仍有效。

服务端通过 `/.well-known/oauth-protected-resource/mcp` 和 `/.well-known/oauth-authorization-server` 提供发现信息。支持动态注册、授权码、S256 PKCE 与本机回调，并支持本地 Antigravity 的专用回调地址 `https://antigravity.google/oauth-callback`。访问令牌有效一小时，刷新令牌轮换，授权在 30 天后到期。OAuth 令牌仅适用于本实例的 MCP，不能管理浏览器会话、个人令牌、应用连接或写入「我理解了」。每次访问和刷新均重新核对白名单。

Antigravity CLI 运行 `agy mcp add artifact-board https://board.example.org/mcp` 后，在 `/mcp` 中选择对应服务并点 Authenticate。在浏览器确认账号和回调域名，将一次性授权码粘贴回该客户端的授权输入框。无需固定 Authorization 请求头。

## 工具与示例

完整工具入参与权限见 [V2 契约](contract-v2.md#5-mcp-server-mcp-streamable-http)。HTTP 与 MCP 共用同一套输入校验、鉴权及 Board 服务。每次请求都重新认证。

```js
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const client = new Client({ name: 'artifact-agent', version: '1.0.0' });
await client.connect(new StreamableHTTPClientTransport(
  new URL('http://127.0.0.1:19486/mcp'),
  { requestInit: { headers: { Authorization: 'Bearer local-demo-token' } } }
));
const catalog = await client.readResource({ uri: 'artifact://catalog' });
const boards = await client.callTool({ name: 'list_boards', arguments: {} });
console.log(JSON.parse(catalog.contents[0].text), boards.structuredContent.result);
await client.close();
```

所有成员可用 `whoami`、`list_members`、`list_boards`、`get_board`、`save_draft`、`record_receipt`、`record_verification`、`comment`、`get_agent_context`、`save_agent_context` 和 `delete_agent_context`。发布和回滚由成员在网页端或 HTTP API 操作，MCP 仅负责草稿写入。

先查 `whoami` 获取当前成员。用 `list_members` 查找看板的预期读者 `recipientIds`、看板和行动项的 `ownerId`、条款的 `requiredApproverIds`。服务端自动记录本人身份。所有成员均可读取 `artifact://catalog`。成功返回 `structuredContent.result` 和等价 JSON 文本，业务失败返回 `isError: true` 及 `{error,status,details?}`，无效凭证返回 HTTP 401。

使用 `get_board(includeHistory=true)` 读取审计历史，BoardDetail 中的 comments 提供跨版本批注，agentContext 提供面向 Agent 的上下文索引，正文通过 `get_agent_context` 按需读取，通过 `save_agent_context` / `delete_agent_context` 维护。
