# Web HTTP API 与 A2UI

所有路由、参数及返回字段见 [V2 契约](contract-v2.md#4-http-rest-api-api)。本地示例地址为 `http://127.0.0.1:19486`。使用 `Authorization: Bearer <token>`，JSON 请求含 `Content-Type: application/json`。

认证后的 `GET /api/session` 返回 actor 及角色，scope 角色含 boardId。所有写操作的 body 使用契约字段，若额外携带 boardId，须与路径一致。HTTP 错误形如 `{error,status,details?}`。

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

列表优先展示最新发布版本；未发布时 owner/editor 可看到草稿信息。Reviewer/viewer 的 `draftVersion=null`，`hasDraft=false`，`hasUnpublishedChanges=false`，BoardDetail 省略 draftMeta。历史与草稿视图的 canInteract 为 false。GET 详情的 `includeHistory=1` 包含审计事件，默认 history 为空数组。

通过 ping 的 currentRevision、draftVersion、lastEventId 变化刷新 BoardDetail。Reviewer/viewer 的探针仅反映已发布视图可见的变化。发布与草稿更新可携带版本计数执行 CAS。

`POST /api/boards/:id/shares` 的 url 为 `<origin>/review#<token>`。前端读取 hash 并在后续请求中发送 Bearer token。Share 列表返回 `{id,boardId,recipient,role,createdAt,revokedAt}`，原始 token 只在创建时返回。

## A2UI v1.0

`/api/catalog`、`/a2ui/v1_0/catalog.json` 与 MCP Resource 返回相同 JSON，目录 ID 为 `https://artifact-board.local/a2ui/v1_0/catalog.json`。目录由 Board 根组件以及 Agreement、Action、Deliverable、Verification 四种卡片组件的 Schema 组成，并附 documentSchema。

BoardDetail 的 a2ui 包含两条消息。createSurface 描述组件，Board 的 children 引用卡片 ID；updateDataModel 将 actionStates、verifications、receipts、commentCounts、pulse 设置到根路径 /。组件中的 @path 绑定当前投影值。Surface ID 由 Board ID 与发布版本号或草稿版本号确定；缺省 span 在编译时补齐。交互使用 BoardDetail 的 canInteract 与 role 决定可用操作，调用契约中的 HTTP 端点。
