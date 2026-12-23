# MCP Streamable HTTP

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

| Tool | Owner | Editor | Reviewer | Viewer |
| --- | --- | --- | --- | --- |
| `list_boards` | ✓ | ✓ | ✓ | ✓ |
| `get_board` | ✓ | ✓ | ✓ | ✓ |
| `save_draft` | ✓ | ✓（仅更新） | | |
| `publish` | ✓ | | | |
| `record_receipt` | ✓ | ✓ | ✓ | |
| `record_verification` | ✓ | ✓ | ✓ | |
| `comment` | ✓ | ✓ | ✓ | |

所有角色均可读取唯一 Resource `artifact://catalog`。成功工具返回 `structuredContent.result` 和等价的 JSON 文本。业务失败返回 `isError: true` 及 `{error,status,details?}`；协议级输入错误由 MCP SDK 返回。无效凭证或撤销 token 在 HTTP 层返回 401。

分享、撤销及回滚通过 Web HTTP API 操作。使用 `get_board(includeHistory=true)` 读取审计历史，BoardDetail 中的 comments 提供跨版本批注。
