# V2 数据模型

文档字段、状态枚举和 ID 规则见 [V2 契约](contract-v2.md#2-document-schema-json)。运行时使用 Zod 严格验证，目录提供对应 JSON Schema。文档内所有卡片和子项共享 ID 命名空间，序列化 UTF-8 文档上限为 250 KiB。

| 表 | 内容 |
| --- | --- |
| `ap_boards` | Board 身份及当前发布版本 |
| `ap_drafts` | 可编辑文档、基线版本及 CAS 计数 |
| `ap_revisions` | 不可变文档快照、版本号与发布说明 |
| `ap_action_states` | 每版行动项当前状态及备注 |
| `ap_verifications` | 每版核验实测及记录者 |
| `ap_receipts` | 版本锚定的不可变具名回执 |
| `ap_comments` | 跨版本批注线程与解决状态 |
| `ap_agent_context` | 面向 Agent 的高带宽执行上下文记录，按 `(board_id, target_id, context_key)` 索引 |
| `ap_agent_connections` | OAuth 应用连接、成员、授权标识、到期和撤销时间。授权码和令牌由 Cloudflare OAuth Provider 在 OAUTH_KV 管理 |
| `ap_members` | Google 成员 ID、姓名、唯一工作别名、邮箱、头像和个人凭证哈希 |
| `ap_events` | 追加式审计事件 |

## 草稿与正式版

创建默认生成草稿，`publishImmediately=true` 时同时生成 v1。草稿的 `draftVersion` 从 1 开始，replace、patch 和恢复历史草稿时递增。Patch 依次执行 `update_meta`、`upsert_card`、`remove_card` 后验证完整文档。已有卡片原位替换，提供 `afterId` 时移至锚点后方。新卡片默认追加。

发布在同一 D1 batch 内写入 revision、继承状态、更新基线和追加审计事件。CAS 冲突返回 409。行动项仅在序列化内容完全一致时继承上一版实测状态，变更后的行动项使用文档中的 `defaultStatus`（缺省为 `todo`）。核验实测按版本分别保存，新的版本使用其文档中的初始核验值。

回滚到草稿复制指定历史文档。发布回滚产生下一不可变版本，遵循相同的行动状态继承规则。已有历史版本可通过正整数 ref 读取。

## 回执、核验和批注

回执写入当前正式版。每次调用均保留不可变记录，投影按目标及 actor 展示最新具名回执。当前版本缺少同一 actor 的回执时，仍在文档中的目标可显示之前最新的回执，带 `stale: true`。同一 actor 重新签收后该回执变为当前有效记录。历史版本的投影以该版本为截止点，审计事件保留每次提交，detail.via 记录 mcp 或 http。

条款的 `proposed` 可为变更文字、包含拟议条款字段的对象或 null。是否接受提案由草稿修改与发布决定。回执仅证明指定版本的现行条款。

核验记录更新当前版本的实测值、证据、状态、记录者和时间。未提供 observed 或 evidenceRef 时保留已有值。跨版本批注可定位 `_board`、card 或 sub-item ID。回复沿原线程延续，即使目标已被移除。只有根评论可解决、重开及计入未解决数量。

## 我理解了

非空卡片可由本人在网页草稿或当前发布版上标记理解。每次标记或撤回都追加到 ap_events。按看板、卡片 ID、内容指纹和成员 ID 合并，同一个成员只显示一个头像。历史版本只读。标记与回执独立，不参与签收或进度计算。

内容指纹包含卡片字段、交付附件的文件名和摘要、核验实测值及依据。布局宽度、对象字段顺序、行动进度、回执、批注和 Agent 上下文均不影响指纹。相同内容跨版本复用标记，恢复到相同内容也会显示该内容已有的标记。

## Agent 上下文信道

`ap_agent_context` 复用 `board_id` 与 `target_id`（默认 `_board`，也可指向草稿或当前发布版中的任意卡片及子项），通过短标识符 `key` 区分不同主题条目。相同 `(board_id, target_id, key)` 写入时覆盖更新并保留原始创建时间，单条正文上限 64 KiB，单看板上限 50 条。

Agent 上下文从草稿阶段起即可读写，不递增 `draftVersion`，不触发未发布变更提示，也不参与 Pulse 和「我理解了」计算。`get_board` 仅返回不含正文的轻量索引，正文通过专用接口按需拉取。写入与删除均追加审计事件 `agent_context_saved` / `agent_context_deleted` 并刷新看板更新时间。

## Pulse

服务端根据所选文档和投影实时计算。

- 行动汇总按 `todo/in_progress/blocked/done` 统计。
- 核验汇总按 `untested/blocked/passed/failed` 统计。
- 条款汇总只使用当前版本各 actor 的最新回执。存在 `changes_requested` 时计为需修改。每位 requiredApprover（按成员 ID，旧版快照按 actorLabel）均 approved 或 waived 时计为通过。没有指定 approver 时至少需要一条 approved 或 waived。
- `openCommentCount` 统计未解决的根线程，`staleReceiptCount` 统计仍可见的过期具名回执。
- 所有行动完成、核验通过、条款确认，并且未解决批注及过期回执均为零时，`canSignOff=true`。Headline 展示首个阻碍签收的原因。

草稿视图使用文档初始状态和跨版本批注。正式版和历史版按所选版本读取行动、核验和回执记录。
