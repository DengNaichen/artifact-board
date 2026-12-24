# Web HTTP API 与 A2UI

所有路由、参数及返回字段见 [V2 契约](contract-v2.md#4-http-rest-api-api)。本地示例地址为 `http://127.0.0.1:19486`。使用 `Authorization: Bearer <token>`，JSON 请求含 `Content-Type: application/json`。

网页以 Google 会话访问。GET /api/session 返回当前成员，GET /api/members 返回成员目录。所有写操作的 body 使用契约字段，若额外携带 boardId，须与路径一致。HTTP 错误形如 `{error,status,details?}`。

| 状态 | 含义 |
| --- | --- |
| 200 / 201 | 成功（创建 Board 返回 201） |
| 400 | 输入校验失败 |
| 401 | 无效、缺失或已撤销的凭证 |
| 403 | 能力或 Origin 无权限 |
| 404 | 资源不存在、超出授权范围或无发布版本 |
| 405 | 路径不支持请求方法 |
| 409 | 草稿或发布版本冲突 |

## 读取与同步

所有成员均能查看全部草稿，列表优先展示最新发布版本。历史与草稿视图的 canInteract 为 false。GET 详情的 `includeHistory=1` 包含审计事件，默认 history 为空数组。

通过 ping 的 currentRevision、draftVersion、lastEventId 变化刷新 BoardDetail。发布与草稿更新可携带版本计数执行 CAS。

同源浏览器会话可通过 `POST /api/me/token` 生成个人凭证，通过 `DELETE /api/me/token` 撤销。

## 卡片理解标记

BoardDetail 的 `understandings[cardId]` 包含内容指纹 `key` 和成员列表 `people`。空卡片没有对应条目。使用同源网页会话向 `POST /api/boards/:id/understanding` 提交 `{cardId, key, revision, understood}`，草稿额外传入 `draftVersion`。传 false 撤回本人标记，内容过期返回 409。MCP 可以随 get_board 读取，个人令牌不能写入。

## A2UI v1.0

`/api/catalog`、`/a2ui/v1_0/catalog.json` 与 MCP Resource 返回相同 JSON，目录 ID 为 `https://artifact-board.local/a2ui/v1_0/catalog.json`。目录由 Board 根组件以及 Agreement、Action、Deliverable、Verification 四种卡片组件的 Schema 组成，并附 documentSchema。

BoardDetail 的 a2ui 包含两条消息。createSurface 描述组件，Board 的 children 引用卡片 ID；updateDataModel 将 actionStates、verifications、receipts、commentCounts、pulse 设置到根路径 /。组件中的 @path 绑定当前投影值。Surface ID 由 Board ID 与发布版本号或草稿版本号确定；缺省 span 在编译时补齐。交互使用 BoardDetail 的 canInteract 决定可用操作，调用契约中的 HTTP 端点。
