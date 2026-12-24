# Artifact Board v2 Contract (Astra 4+1 Model + 7-Tool MCP + Web API)

## 1. Core Model: 1 Board = 1 Task, 1 Board = N Cards

A Board document has metadata and an ordered array of orthogonal cards across 4 primitives:
- `agreement`: rules, acceptance criteria, scope proposals (proposals never silently overwrite active clauses).
- `action`: commitments with owner, schedule (`start`/`end` on `timeScale`), `dueDate`, dependencies. Frontend renders the exact same data in either `gantt` or `list` view.
- `deliverable`: versioned outputs (Markdown supporting GFM tables, Mermaid, code blocks, file trees; optional `versionLabel`, `diffSummary`, `artifacts[]`, `coversAgreements[]`).
- `verification`: structured observations (`expected` vs `observed`, `status: 'untested'|'blocked'|'passed'|'failed'`, `evidenceRef`) bound to agreement/deliverable references.

Cross-cutting primitives:
- `receipt`: attributed, immutable attestation bound to `(board_id, revision, target_id)` (`action: 'submitted'|'approved'|'changes_requested'|'waived'|'accepted'`, optional `actionStatus` when targeting an action item). Old revision approvals never silently carry over; changed targets surface as `stale`.
- `comment`: cross-version threaded comments anchored to stable `target_id` (`_board`, `card.id`, or sub-item `id`), with `open | resolved` state on root threads.
- `pulse`: server-computed read-only summary projected from the 4 cards + receipts + comments (`canSignOff`, `headline`, `actionSummary`, `verificationSummary`, `agreementSummary`, `openCommentCount`, `staleReceiptCount`).

## 2. Document Schema (JSON)

```json
{
  "title": "核心平台 Q2 交付",
  "summary": "端到端交付追踪与核验看板",
  "project": "default",
  "owner": "项目负责人",
  "dueDate": "12/26",
  "cards": [
    {
      "id": "schedule",
      "type": "action",
      "title": "阶段排期与行动项",
      "subtitle": "W1–W8 排期",
      "span": "full",
      "defaultView": "gantt",
      "timeScale": ["W1", "W2", "W3", "W4", "W5", "W6", "W7", "W8"],
      "todayMarker": "W4",
      "items": [
        {
          "id": "act_arch",
          "title": "架构评审",
          "owner": "技术负责人",
          "period": "W1–W2",
          "start": 1,
          "end": 2,
          "dueDate": "12/20",
          "dependsOn": [],
          "agreementRef": "cl_schema",
          "defaultStatus": "done"
        }
      ]
    },
    {
      "id": "terms",
      "type": "agreement",
      "title": "验收约定与范围边界",
      "subtitle": "现行条款",
      "span": "wide",
      "markdown": "所有生产切换需完成双侧核验。",
      "clauses": [
        {
          "id": "cl_schema",
          "title": "Schema 分层契约确认",
          "condition": "明确 ods 与 source_snapshot 分层职责及清理排期",
          "requiredEvidence": "Schema 规划说明与核验记录",
          "proposed": null,
          "requiredApproverIds": ["google:123"]
        }
      ]
    },
    {
      "id": "delivery_v2",
      "type": "deliverable",
      "title": "生产交付说明",
      "subtitle": "v2.1-rc1",
      "span": "narrow",
      "versionLabel": "2026.12.22-rc1",
      "diffSummary": "补全 manifest 目录说明与回滚脚本",
      "markdown": "```text\ns3://prod/\n├── incoming/\n└── manifest/\n```",
      "artifacts": [
        { "id": "pkg_prod", "name": "prod-bundle.zip", "digest": "sha256:9f86d081", "kind": "archive", "description": "生产函数包" }
      ],
      "coversAgreements": ["cl_schema"]
    },
    {
      "id": "verify_sync",
      "type": "verification",
      "title": "双侧核验与实配对账",
      "subtitle": "prod 环境",
      "span": "full",
      "environment": "prod",
      "targetVersion": "2026.12.22-rc1",
      "method": "Redshift 双侧行数与延迟核验",
      "entries": [
        {
          "id": "ver_rows",
          "subject": "全量表行数一致率",
          "agreementRef": "cl_schema",
          "deliverableRef": "delivery_v2",
          "expected": "64/64 表 0 差异",
          "observed": "64/64 表 0 差异",
          "status": "passed",
          "evidenceRef": "reconcile-run-20261222"
        }
      ]
    }
  ]
}
```

### Span Values
`span`: `'full'` (12 cols), `'half'` (6 cols), `'wide'` (7 cols), `'narrow'` (5 cols). Default when omitted: `action`/`verification` -> `'full'`, `agreement` -> `'wide'`, `deliverable` -> `'narrow'`.

### ID Rules
All IDs (`card.id`, `clause.id`, `action.item.id`, `artifact.id`, `verification.entry.id`) match `^[A-Za-z][A-Za-z0-9_-]{0,63}$`, exclude JS prototype keys and `root`, and are unique within a Board document. Max serialized UTF-8 document size: 250 KiB.

## 3. Workspace members

One instance is one workspace. All admitted members can read, edit and publish every board. The server derives the actor from the Google session or personal token. The member ID uses the Google subject and stays stable across name changes.

The optional document field `recipientIds` identifies intended readers by member ID. It is also supported by `update_meta` (use an empty array to clear). It grants no permissions and sends no messages. Board detail provides `createdBy` from the initial creation event and `recipients` with current labels. The creator is independent of subsequent editors and the assigned owner.

Use `ownerId` on the document and action items, and `requiredApproverIds` on agreement clauses and proposals. Get the IDs from `list_members`. The server fills in display labels. A board with no owner defaults to its creator. Free-text owners remain available for descriptive labels. For old clients, unique signer names are resolved on save. Unknown and ambiguous names require explicit IDs. Member records expose the verified work name in `alias`, the original Google name in `profileName`, and the preferred name in `label`. Explicit signer IDs always take precedence. On legacy name-only clauses, `BoardDetail.legacySignerIds` maps exact verified aliases to member IDs without rewriting the document. Unbound slots are locked. Attempts to sign for someone else return 403. Unassigned clauses are open to all members.

## 4. HTTP REST API (`/api/*`)

Use a Google session cookie or `Authorization: Bearer <personal-token>`. Loopback demo mode also accepts `local-demo-token` and `local-peer-token`.

- `GET /` -> JSON health (when static assets not mounted) OR SPA `index.html` (when `web/dist` assets are mounted).
- `GET /api/session` returns `{ actor: { id, label, alias, profileName, email, picture } }`.
- `GET /api/members` returns an array of admitted members who have signed in.
- `POST /api/me/token` rotates the personal token and returns `{ token }` once. `DELETE /api/me/token` revokes it. Both require a same-origin browser session.

- `GET /api/catalog` & `GET /a2ui/v1_0/catalog.json` -> A2UI v1.0 Custom Catalog JSON Schema (`https://artifact-board.local/a2ui/v1_0/catalog.json`) + document schema.
- `GET /api/boards?project=...` -> `BoardSummary[]`:
  `{ id, project, title, summary, owner, dueDate, currentRevision, hasDraft, hasUnpublishedChanges, draftVersion, cardCount, pulse, updatedAt }`
- `POST /api/boards` -> body `{ document, publishImmediately?: boolean, changelog?: string }` -> `201 BoardDetail`
- `GET /api/boards/:id?ref=published|draft|<n>&includeHistory=0|1` -> `BoardDetail`:
  ```json
  {
    "id": "uuid",
    "project": "default",
    "ref": "published",
    "revision": 2,
    "currentRevision": 2,
    "revisionId": "uuid-or-null",
    "document": { "...": "..." },
    "pulse": {
      "canSignOff": false,
      "headline": "暂不能签收 · 1 条约定待确认",
      "actionSummary": { "total": 4, "done": 1, "inProgress": 1, "blocked": 0, "todo": 2 },
      "verificationSummary": { "total": 3, "passed": 2, "failed": 0, "blocked": 0, "untested": 1 },
      "agreementSummary": { "total": 2, "approved": 1, "changesRequested": 0, "pending": 1 },
      "openCommentCount": 2,
      "staleReceiptCount": 0
    },
    "actionStates": { "act_arch": { "status": "done", "note": "", "updatedAt": "..." } },
    "verifications": { "ver_rows": { "observed": "64/64 表 0 差异", "status": "passed", "evidenceRef": "...", "actorId": "google:123", "actorLabel": "Sam", "updatedAt": "..." } },
    "receipts": { "cl_schema": [{ "id": "...", "actorId": "...", "actorLabel": "甲方评审", "action": "approved", "note": "...", "revision": 2, "stale": false, "createdAt": "..." }] },
    "comments": [{ "id": "...", "boardId": "...", "targetId": "schedule", "parentId": null, "revision": 2, "body": "...", "attachmentIds": [], "actorId": "...", "actorLabel": "甲方评审", "status": "open", "resolvedBy": null, "resolvedAt": null, "createdAt": "..." }],
    "attachments": [],
    "agentContext": [{ "targetId": "_board", "key": "handoff", "summary": "分支锚点与核验命令", "revision": 2, "sizeBytes": 512, "actorId": "google:123", "actorLabel": "Sam", "createdAt": "...", "updatedAt": "..." }],
    "commentCounts": { "schedule": 2 },
    "revisions": [{ "revision": 2, "revisionId": "...", "changelog": "...", "actorLabel": "...", "createdAt": "..." }],
    "history": [],
    "draftMeta": { "baseRevision": 2, "draftVersion": 3, "hasUnpublishedChanges": true, "actorId": "google:123", "actorLabel": "Sam", "updatedAt": "..." },
    "canInteract": true,
    "createdAt": "...",
    "updatedAt": "...",
    "a2ui": [ { "version": "1.0", "createSurface": {} }, { "version": "1.0", "updateDataModel": {} } ]
  }
  ```
- `GET /api/boards/:id/ping` -> `{ currentRevision, draftVersion, hasUnpublishedChanges, lastEventId, updatedAt }`
- `POST|PATCH|PUT /api/boards/:id/draft` -> `{ expectedDraftVersion, mode: 'replace'|'patch', document?, operations? }` (`patch` ops: `update_meta`, `upsert_card` `{ card, afterId? }`, `remove_card` `{ cardId }`) -> `BoardDetail (ref='draft')`
- `POST /api/boards/:id/publish` -> `{ expectedDraftVersion?, expectedRevision?, changelog? }` -> `BoardDetail (ref=newRevision)`
- `POST /api/boards/:id/rollback` -> `{ targetRevision, mode: 'to_draft'|'publish', changelog? }` -> `BoardDetail`
- `POST /api/boards/:id/receipts` -> `{ revision, targetId, action: 'submitted'|'approved'|'changes_requested'|'waived'|'accepted', note?, actionStatus?: 'todo'|'in_progress'|'blocked'|'done' }` -> `BoardDetail`
- `POST /api/boards/:id/verifications` -> `{ revision, entryId, status: 'untested'|'blocked'|'passed'|'failed', observed?, evidenceRef? }` -> `BoardDetail`
- `POST /api/boards/:id/comments` -> `{ revision, targetId, parentId?, body, attachmentIds? }` -> `Comment`
- `POST /api/boards/:id/comments/resolve` -> `{ commentId, status: 'resolved'|'open' }` -> `Comment`
- `GET /api/boards/:id/agent-context?targetId=...&key=...` -> `AgentContextEntry[]` (includes `body`)
- `POST|PUT /api/boards/:id/agent-context` -> `{ targetId?, key, summary?, body, revision? }` -> `AgentContextEntry`
- `DELETE /api/boards/:id/agent-context?targetId=...&key=...` (or JSON body `{ targetId?, key }`) -> `{ deleted: true, boardId, targetId, key }`

## 5. MCP Server (`/mcp`, Streamable HTTP)

### Resource
- `artifact://catalog` (read-only JSON): returns full A2UI v1.0 Custom Catalog & Board Document Schema.

### 11 Core Tools
1. `list_boards`: `{ project? }` -> `BoardSummary[]`
2. `get_board`: `{ boardId, ref?: 'published'|'draft'|number, includeHistory?: boolean }` -> `BoardDetail` (includes lightweight `agentContext` index without `body`)
3. `save_draft`:
   - Create mode (omit `boardId`): `{ document }` (always creates a draft; publishing happens in the web UI or HTTP API)
   - Update mode (`boardId` + `expectedDraftVersion`): `{ boardId, expectedDraftVersion, mode: 'replace'|'patch', document?, operations? }`
4. `record_receipt`: `{ boardId, revision, targetId, action, note?, actionStatus? }`
5. `record_verification`: `{ boardId, revision, entryId, status, observed?, evidenceRef? }`
6. `comment`:
   - `op: 'add'` -> `{ boardId, revision, targetId, parentId?, body, attachmentIds? }`
   - `op: 'resolve' | 'reopen'` -> `{ boardId, commentId }`
7. `whoami` returns the current member.
8. `list_members` returns the workspace directory.
9. `get_agent_context`: `{ boardId, targetId?, key? }` -> `AgentContextEntry[]` (returns full entries with `body`)
10. `save_agent_context`: `{ boardId, targetId?, key, summary?, body, revision? }` -> `AgentContextEntry`
11. `delete_agent_context`: `{ boardId, targetId?, key }` -> `{ deleted: true, boardId, targetId, key }`

## 6. Attachments & Screenshots Extension (v2.1)

### Storage & Schema (`migrations/0002_attachments.sql`)
- R2 Bucket binding in `wrangler.jsonc`: `r2_buckets: [{ "binding": "FILES", "bucket_name": "artifact-board-files" }]`.
- Table `ap_attachments`:
  - `id TEXT PRIMARY KEY` (UUID)
  - `board_id TEXT NOT NULL REFERENCES ap_boards(id)`
  - `target_id TEXT NOT NULL DEFAULT '_board'`
  - `filename TEXT NOT NULL`
  - `content_type TEXT NOT NULL`
  - `size_bytes INTEGER NOT NULL`
  - `sha256 TEXT NOT NULL`
  - `r2_key TEXT NOT NULL UNIQUE`
  - `actor_id TEXT NOT NULL`
  - `actor_label TEXT NOT NULL`
  - `created_at TEXT NOT NULL`
- Column added to `ap_comments`: `attachment_ids TEXT NOT NULL DEFAULT '[]'` (JSON array of attachment UUIDs belonging to the same board).

### Attachment Object Shape
```json
{
  "id": "uuid",
  "boardId": "uuid",
  "targetId": "verify_sync",
  "filename": "console-error.png",
  "contentType": "image/png",
  "sizeBytes": 48210,
  "sha256": "hex...",
  "actorId": "google:...",
  "actorLabel": "甲方评审",
  "createdAt": "2026-12-23T...",
  "url": "/api/boards/<boardId>/attachments/<id>"
}
```

### HTTP Endpoints
- `POST /api/boards/:id/attachments`:
  - `multipart/form-data` with `file` (required, max 10 MiB) and optional `targetId` (defaults to `'_board'`; validated against identifier/`_board`).
  - Allowed MIME types: `image/png`, `image/jpeg`, `image/webp`, `image/gif`, `application/pdf`, `text/csv`, `text/plain`, `text/markdown`, `application/json`, `application/zip`, `application/octet-stream` (only when filename ends with `.csv`, `.log`, `.sql`, `.json`, `.zip`, `.md`, `.txt`, `.pdf`). Reject SVG/HTML/JS (`400`).
  - Returns `201` with Attachment JSON. Also logs `attachment_uploaded` event into `ap_events`.
- `GET /api/boards/:id/attachments?targetId=...`: returns `Attachment[]`.
- `GET /api/boards/:id/attachments/:attachmentId`: streams binary from R2 with `Content-Type`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox`, `Cache-Control: private, no-store`, and `Content-Disposition: inline` for safe images (`png/jpeg/webp/gif`) or `attachment` for all other files, with a safely escaped filename.
- `GET /api/boards/:id` (`BoardDetail`) now includes `attachments: Attachment[]`, and each item in `comments[]` includes `attachmentIds: string[]`.
- `POST /api/boards/:id/comments` and MCP `comment` (`op: 'add'`) accept optional `attachmentIds?: string[]` (at most 10 UUIDs, validated to exist on the same `boardId`).

### Mermaid Rendering (Frontend)
- Any fenced ` ```mermaid ` code block inside `deliverable.markdown` or `agreement.markdown` renders client-side via local bundled `mermaid` into a dark R3-B themed SVG (transparent/dark surface `#0E1012`, node fill `#161920`, hairline border `rgba(255,255,255,0.12)`, text `#E8EAEE`, edge `#525866`, accent `#5E6AD2`), with a quiet toggle between rendered diagram and source code, click-to-zoom lightbox, and graceful fallback to code block on syntax error.

## 7. Agent Context Channel (`migrations/0007_agent_context.sql`)

- Table `ap_agent_context` keyed by `(board_id, target_id, context_key)`.
- Stores execution-level context for agents outside the human-facing board summary (e.g., repo/branch/commit anchors, technical constraints, eliminated paths, reproduction commands, handoff notes).
- Anchored to `_board`, any card ID, or any sub-item ID present in either the board's current draft or published document.
- Writable from draft stage onward without mutating `draftVersion`, `hasUnpublishedChanges`, `pulse`, `receipts`, or card understanding fingerprints.
- Key pattern: `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$` (excluding JS prototype keys). Max `summary`: 500 chars. Max `body`: 64 KiB UTF-8. Max 50 entries per board.
- `BoardDetail.agentContext` exposes lightweight metadata summaries (excluding `body`). Full entries are read via `GET /api/boards/:id/agent-context` or MCP `get_agent_context`.
- Mutations append `agent_context_saved` and `agent_context_deleted` events to `ap_events` and update `ap_boards.updated_at`.
