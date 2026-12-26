import { canSignClause, evaluateClauseStatus } from '../types/board';
import type {
  ActionStatus, AgreementCardData, BoardAttachment, BoardDetail, BoardDocument, BoardRef, BoardSummary,
  CardUnderstandingState, CommentItem, PingResponse, Pulse, Receipt, ReceiptAction, SessionInfo, VerificationStatus,
} from '../types/board';

interface DemoBoardRecord {
  id: string; project: string; currentRevision: number; draftVersion: number; hasUnpublishedChanges: boolean; lastEventId: number;
  draftDoc: BoardDocument; snapshots: Record<number, BoardDocument>;
  revisions: Array<{ revision: number; revisionId: string; changelog: string; actorLabel: string; createdAt: string }>;
  actionStates: Record<string, { status: ActionStatus; note?: string; updatedAt: string }>;
  verifications: Record<string, { observed: string; status: VerificationStatus; evidenceRef?: string; actorLabel: string; updatedAt: string }>;
  receipts: Record<string, Receipt[]>; comments: CommentItem[]; attachments: BoardAttachment[]; createdAt: string; updatedAt: string;
}

const DEMO_CSV = 'table_name,ods_rows,snapshot_rows,diff,checked_at\ncore_orders,14829010,14829010,0,2026-12-22T14:05:12Z\ncore_accounts,2391405,2391405,0,2026-12-22T14:05:14Z\ncore_ledgers,89104220,89104220,0,2026-12-22T14:05:19Z\nauth_sessions,612880,612880,0,2026-12-22T14:05:21Z\nmanifest_checkpoints,64,64,0,2026-12-22T14:05:22Z';
const FALLBACK_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const TECH = '技术负责人', DELIV = '交付负责人', ACC = '验收负责人';

function createDemoArchitecturePng(): string {
  if (typeof document === 'undefined') return FALLBACK_PNG;
  try {
    const canvas = Object.assign(document.createElement('canvas'), { width: 880, height: 500 });
    const ctx = canvas.getContext('2d');
    if (!ctx) return FALLBACK_PNG;
    const SANS = '-apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif', MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace';
    const text = (s: string, x: number, y: number, c: string, f: string) => { ctx.fillStyle = c; ctx.font = f; ctx.fillText(s, x, y); };
    const box = (x: number, y: number, w: number, h: number, fill: string, stroke: string, lw = 1) => {
      ctx.fillStyle = fill; ctx.beginPath(); ctx.roundRect(x, y, w, h, 8); ctx.fill(); ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke();
    };
    ctx.fillStyle = '#0E1012'; ctx.fillRect(0, 0, 880, 500);
    ctx.strokeStyle = 'rgba(255,255,255,0.035)'; ctx.lineWidth = 1;
    for (let x = 40; x < 880; x += 40) { ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, 500); ctx.stroke(); }
    for (let y = 40; y < 500; y += 40) { ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(880, y + 0.5); ctx.stroke(); }
    text('Canary Architecture & Latency Snapshot · v2.1-rc1', 36, 46, '#E8EAEE', `500 18px ${SANS}`);
    text('prod-canary  |  2,000 RPS  |  P99 142ms  |  0 diff (64/64 tables)', 36, 70, '#8B909A', `13px ${MONO}`);
    ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.beginPath(); ctx.moveTo(36, 88.5); ctx.lineTo(844, 88.5); ctx.stroke();
    for (const [x, y, w, h, t, s, on] of [
      [36, 122, 184, 72, 'Auth Gateway', 'Dual-Key · 10% canary', true], [262, 122, 184, 72, 'Sync Worker', 'Idempotent batching'],
      [488, 114, 178, 56, 'Redshift ODS', '64 tables · 0 diff'], [488, 186, 178, 56, 'Snapshot S3', '7d rollback window'],
      [706, 146, 138, 64, 'v2.0 Rollback', '< 120s switch'],
    ] as Array<[number, number, number, number, string, string, boolean?]>) {
      box(x, y, w, h, '#161920', on ? 'rgba(94,106,210,0.85)' : 'rgba(255,255,255,0.14)', on ? 1.5 : 1);
      text(t, x + 16, y + 30, '#E8EAEE', `500 14px ${SANS}`); text(s, x + 16, y + 52, '#8B909A', `12px ${MONO}`);
    }
    ctx.strokeStyle = ctx.fillStyle = '#6E737D'; ctx.lineWidth = 1.4;
    for (const [x1, y1, x2, y2, dash] of [[220, 158, 262, 158], [446, 146, 488, 142], [446, 170, 488, 214], [666, 142, 706, 172, 1], [666, 214, 706, 186, 1]]) {
      ctx.save(); if (dash) ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.restore();
      ctx.beginPath(); ctx.moveTo(x2, y2); ctx.lineTo(x2 - 7, y2 - 4); ctx.lineTo(x2 - 7, y2 + 4); ctx.closePath(); ctx.fill();
    }
    box(40, 274, 802, 186, '#111317', 'rgba(255,255,255,0.08)');
    text('P99 Latency Trace (ms) · Target < 160ms', 60, 302, '#E8EAEE', `500 13px ${SANS}`);
    text('avg 128ms   p95 136ms   p99 142ms', 580, 302, '#8B909A', `12px ${MONO}`);
    ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(60, 336.5); ctx.lineTo(820, 336.5); ctx.stroke(); ctx.restore();
    const pts = [138, 134, 141, 136, 132, 139, 142, 137, 135, 140, 133, 136, 141, 138, 134, 139, 142, 137];
    ctx.strokeStyle = '#5E6AD2'; ctx.lineWidth = 2; ctx.beginPath();
    pts.forEach((v, i) => { const x = 64 + i * (750 / (pts.length - 1)), y = 436 - ((v - 100) / 80) * 116; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.stroke();
    return canvas.toDataURL('image/png');
  } catch { return FALLBACK_PNG; }
}

const nowIso = () => new Date().toISOString();
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const cmt = (id: string, boardId: string, targetId: string, revision: number, actorId: string, actorLabel: string, body: string, createdAt: string, extra: Partial<CommentItem> = {}): CommentItem =>
  ({ id, boardId, targetId, parentId: null, revision, body, actorId, actorLabel, status: 'open', resolvedBy: null, resolvedAt: null, attachmentIds: [], createdAt, ...extra });

function computePulse(doc: BoardDocument, actionStates: DemoBoardRecord['actionStates'], verifications: DemoBoardRecord['verifications'], receipts: DemoBoardRecord['receipts'], comments: CommentItem[]): Pulse {
  const actionSummary = { total: 0, done: 0, inProgress: 0, blocked: 0, todo: 0 };
  const verificationSummary = { total: 0, passed: 0, failed: 0, blocked: 0, untested: 0 };
  const agreementSummary = { total: 0, approved: 0, changesRequested: 0, pending: 0 };
  let staleReceiptCount = 0;
  for (const card of doc.cards) {
    if (card.type === 'action') for (const item of card.items) { const s = actionStates[item.id]?.status ?? item.defaultStatus ?? 'todo'; actionSummary.total++; actionSummary[s === 'in_progress' ? 'inProgress' : s]++; }
    else if (card.type === 'verification') for (const e of card.entries) { verificationSummary.total++; verificationSummary[verifications[e.id]?.status ?? e.status ?? 'untested']++; }
    else if (card.type === 'agreement') for (const cl of card.clauses ?? []) {
      const res = evaluateClauseStatus(cl, receipts[cl.id] ?? []);
      agreementSummary.total++; staleReceiptCount += res.staleReceipts.length;
      agreementSummary[res.state === 'changes_requested' ? 'changesRequested' : res.state]++;
    }
  }
  const openCommentCount = comments.filter((c) => !c.parentId && c.status === 'open').length;
  const blockers = [
    agreementSummary.changesRequested && `${agreementSummary.changesRequested} 条约定需修改`,
    agreementSummary.pending && `${agreementSummary.pending} 条约定待确认`,
    verificationSummary.failed && `${verificationSummary.failed} 项核验未通过`,
    verificationSummary.blocked && `${verificationSummary.blocked} 项核验阻塞`,
    verificationSummary.untested && `${verificationSummary.untested} 项待核验`,
    actionSummary.blocked && `${actionSummary.blocked} 项行动阻塞`,
    actionSummary.todo + actionSummary.inProgress && '仍有未完成行动',
    openCommentCount && '仍有未解决批注', staleReceiptCount && '仍有过期回执',
  ].filter(Boolean) as string[];
  return {
    canSignOff: !blockers.length,
    headline: !blockers.length ? '满足签收基线 · 全部约定与核验已对齐' : `暂不能签收 · ${blockers.slice(0, 2).join(' · ')}`,
    actionSummary, verificationSummary, agreementSummary, openCommentCount, staleReceiptCount,
  };
}

const WEEKS = ['W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'W7', 'W8'];
const Q2_DOC_V2: BoardDocument = {
  title: '核心平台 Q2 交付', summary: '端到端交付追踪与双侧核验看板', project: 'default', owner: TECH, dueDate: '12/26',
  cards: [
    { id: 'schedule', type: 'action', title: '阶段排期与行动项', subtitle: 'W1–W8 排期', span: 'full', defaultView: 'gantt', timeScale: WEEKS, todayMarker: 'W4', items: [
      { id: 'act_arch', title: '架构评审与契约冻结', owner: TECH, ownerId: 'actor-tech', period: 'W1–W2', start: 1, end: 2, dueDate: '12/20', dependsOn: [], agreementRef: 'cl_schema', defaultStatus: 'done' },
      { id: 'act_api', title: '核心接口实现与压测', owner: DELIV, period: 'W2–W5', start: 2, end: 5, dueDate: '12/23', dependsOn: ['act_arch'], agreementRef: 'cl_schema', defaultStatus: 'in_progress' },
      { id: 'act_verify', title: '双侧集成验证与回滚演练', owner: ACC, period: 'W5–W6', start: 5, end: 6, dueDate: '12/25', dependsOn: ['act_api'], agreementRef: 'cl_window', defaultStatus: 'todo' },
      { id: 'act_canary', title: '灰度发布与值班巡检', owner: '联合确认', period: 'W7–W8', start: 7, end: 8, dueDate: '12/26', dependsOn: ['act_verify'], agreementRef: 'cl_window', defaultStatus: 'todo' },
    ] },
    { id: 'terms', type: 'agreement', title: '验收约定与范围边界', subtitle: '现行条款 · 2 项', span: 'wide',
      markdown: '所有生产切换需在对应 Revision 下完成双侧核验与具名回执，条款变更通过提案评审后生效。',
      clauses: [
        { id: 'cl_schema', title: 'Schema 分层契约确认', condition: '明确 ods 与 source_snapshot 分层职责，保留 7 天回滚窗口及自动校验基线。', requiredEvidence: 'Schema 规划说明与全量表行数核验记录', proposed: null, requiredApprovers: ['甲方评审'], requiredApproverIds: ['actor-reviewer'] },
        { id: 'cl_window', title: '灰度发版窗口与值班策略', condition: '12/26 22:00 低峰启动 10% 灰度，持续观察 2 小时无 P99 抖动后放量至 100%。', requiredEvidence: '回滚演练脚本结果与值班通讯录确认', proposed: { condition: '建议先在 12/26 晚保持 10% 灰度过夜，次日早高峰复核延迟指标后再全量切换。', rationale: '降低低峰流量样本不足导致的误判风险' }, requiredApprovers: [TECH, ACC], requiredApproverIds: ['actor-tech', 'actor-acceptance'] },
      ] },
    { id: 'delivery_v2', type: 'deliverable', title: '生产交付说明', subtitle: 'v2.1-rc1', span: 'narrow', versionLabel: '2026.12.22-rc1',
      diffSummary: '补全 manifest 目录结构说明与一键回滚脚本校验摘要',
      markdown: '### 灰度切流与回滚架构\n\n```mermaid\nflowchart TD\n  GW["认证网关 v2.1"] --> KEY["双秘钥轮换校验"]\n  KEY --> SYNC["Sync Worker 幂等"]\n  SYNC --> ODS["Redshift ODS 层"]\n  SYNC --> SNAP["Snapshot 快照层"]\n  ODS -. 120s 一键回切 .-> RB["v2.0 稳定镜像"]\n```\n\n### 目录与部署约束\n\n```text\ns3://prod-release/core-v2/\n├── incoming/\n├── manifest/\n│   └── checksums.json\n└── rollback.sh\n```\n\n| 变更项 | 影响范围 | 兼容策略 |\n| --- | --- | --- |\n| 令牌轮换网关 | Auth API | 双秘钥平滑过渡 |\n| 批量校验管线 | Sync Worker | 幂等键去重 |',
      artifacts: [
        { id: 'pkg_prod', name: 'core-platform-v2.1-rc1.tar.gz', digest: 'sha256:9f86d081884c', kind: 'archive', description: '生产构建产物与 manifest 清单' },
        { id: 'script_rollback', name: 'rollback-v2.sh', digest: 'sha256:4b227777d4dd', kind: 'script', description: '120 秒内恢复至 v2.0 稳定镜像' },
        { id: 'reconcile_csv', name: 'reconcile-run-20261222.csv', digest: 'sha256:81f3c2d9a01e', kind: 'report', description: '64 张核心表双侧行数核验明细', uri: '/api/boards/board-q2-core/attachments/att-demo-csv' },
      ], coversAgreements: ['cl_schema', 'cl_window'] },
    { id: 'verify_sync', type: 'verification', title: '双侧核验与实配对账', subtitle: 'prod 环境 · 3 项', span: 'full', environment: 'prod-canary', targetVersion: '2026.12.22-rc1', method: 'Redshift 双侧行数一致率与网关压测延迟核验', entries: [
      { id: 'ver_rows', subject: '全量核心表行数一致率', agreementRef: 'cl_schema', deliverableRef: 'delivery_v2', expected: '64/64 表 0 差异', observed: '64/64 表 0 差异', status: 'passed', evidenceRef: 'reconcile-run-20261222.csv' },
      { id: 'ver_latency', subject: '认证网关 P99 响应延迟', agreementRef: 'cl_schema', deliverableRef: 'delivery_v2', expected: '< 160 ms @ 2k RPS', observed: '142 ms @ 2k RPS', status: 'passed', evidenceRef: 'canary-arch-snapshot.png' },
      { id: 'ver_rollback', subject: '回滚演练与告警通道恢复', agreementRef: 'cl_window', deliverableRef: 'delivery_v2', expected: '120 秒内恢复且 0 丢单', observed: '', status: 'untested', evidenceRef: '' },
    ] },
  ],
};
const Q2_DOC_V1: BoardDocument = (() => {
  const doc = clone(Q2_DOC_V2);
  const deliv = doc.cards.find((c) => c.id === 'delivery_v2');
  if (deliv?.type === 'deliverable') Object.assign(deliv, { subtitle: 'v2.0-rc0', versionLabel: '2026.12.18-rc0', diffSummary: '初始架构基线交付包' });
  const terms = doc.cards.find((c) => c.id === 'terms') as AgreementCardData | undefined;
  if (terms?.clauses?.[1]) terms.clauses[1].proposed = null;
  return doc;
})();
const BILLING_DOC_V1: BoardDocument = {
  title: '计费引擎迁移评审', summary: '阶梯计价双写核验与只读切流评审', project: 'default', owner: DELIV, dueDate: '12/30',
  cards: [
    { id: 'bil_schedule', type: 'action', title: '迁移阶段排期', subtitle: 'W1–W8 排期', span: 'full', defaultView: 'gantt', timeScale: WEEKS, todayMarker: 'W4', items: [
      { id: 'bil_base', title: '历史 12 期账单对账基线', owner: DELIV, period: 'W1–W3', start: 1, end: 3, dueDate: '12/21', defaultStatus: 'done' },
      { id: 'bil_shadow', title: '双写流量比对与差异收敛', owner: ACC, period: 'W3–W5', start: 3, end: 5, dueDate: '12/26', defaultStatus: 'in_progress' },
      { id: 'bil_read', title: '读链路 10% 灰度切流', owner: TECH, ownerId: 'actor-tech', period: 'W5–W6', start: 5, end: 6, dueDate: '12/28', defaultStatus: 'todo' },
      { id: 'bil_archive', title: '旧库只读归档下线', owner: '联合确认', period: 'W7–W8', start: 7, end: 8, dueDate: '12/30', defaultStatus: 'todo' },
    ] },
    { id: 'bil_terms', type: 'agreement', title: '封账边界与切流约定', subtitle: '现行条款 · 1 项', span: 'wide', markdown: '月度封账窗口前后 24 小时禁止无回切预案的写入切换。',
      clauses: [{ id: 'cl_bil_parity', title: '双写账单一致率门禁', condition: '连续 72 小时双写金额差异率为 0%，且跨时区优惠券边界用例全部覆盖。', requiredEvidence: '双写对账日报与财务复核签字', proposed: null, requiredApprovers: ['财务侧', DELIV] }] },
    { id: 'bil_deliverable', type: 'deliverable', title: '双写引擎发布包', subtitle: 'v1.4-rc2', span: 'narrow', versionLabel: '2026.12.23-rc2', diffSummary: '修复跨时区优惠券抵扣舍入偏差',
      markdown: '### 关键变更\n\n- 统一使用 `Decimal(18, 6)` 中间精度，仅在出账汇总行执行四舍五入\n- 新增幂等扣费死信队列自动告警',
      artifacts: [{ id: 'bil_pkg', name: 'billing-engine-1.4-rc2.zip', digest: 'sha256:e3b0c44298fc', kind: 'archive', description: '计费核心引擎与迁移脚本' }] },
    { id: 'bil_verify', type: 'verification', title: '账单双写核验记录', subtitle: 'staging-shadow', span: 'full', environment: 'staging-shadow', targetVersion: '2026.12.23-rc2', method: '生产镜像流量 30% 双写比对', entries: [
      { id: 'ver_bil_parity', subject: '账单金额一致率', expected: '100% (0 差异)', observed: '99.98% (2 条跨时区边界)', status: 'failed', evidenceRef: 'diff-report-1222' },
      { id: 'ver_bil_latency', subject: '切流延迟增量', expected: '< +20 ms', observed: '+6 ms', status: 'passed', evidenceRef: 'latency-trace-1222' },
    ] },
  ],
};

class DemoStore {
  private boards: DemoBoardRecord[] = [
    {
      id: 'board-q2-core', project: 'default', currentRevision: 2, draftVersion: 3, hasUnpublishedChanges: false, lastEventId: 12,
      draftDoc: clone(Q2_DOC_V2), snapshots: { 1: clone(Q2_DOC_V1), 2: clone(Q2_DOC_V2) },
      revisions: [
        { revision: 2, revisionId: 'rev-q2-2', changelog: '补充生产交付 manifest 目录说明与灰度窗口提案', actorLabel: TECH, createdAt: '2026-12-22T15:30:00Z' },
        { revision: 1, revisionId: 'rev-q2-1', changelog: '初始化 Q2 核心平台交付与排期基线', actorLabel: TECH, createdAt: '2026-12-18T10:00:00Z' },
      ],
      actionStates: { act_arch: { status: 'done', updatedAt: '2026-12-20T18:00:00Z' }, act_api: { status: 'in_progress', updatedAt: '2026-12-22T11:20:00Z' }, act_verify: { status: 'todo', updatedAt: '2026-12-22T11:20:00Z' }, act_canary: { status: 'todo', updatedAt: '2026-12-22T11:20:00Z' } },
      verifications: {
        ver_rows: { observed: '64/64 表 0 差异', status: 'passed', evidenceRef: 'reconcile-run-20261222.csv', actorLabel: TECH, updatedAt: '2026-12-22T14:10:00Z' },
        ver_latency: { observed: '142 ms @ 2k RPS', status: 'passed', evidenceRef: 'canary-arch-snapshot.png', actorLabel: DELIV, updatedAt: '2026-12-22T16:40:00Z' },
        ver_rollback: { observed: '', status: 'untested', evidenceRef: '', actorLabel: ACC, updatedAt: '2026-12-22T16:40:00Z' },
      },
      receipts: {
        cl_schema: [{ id: 'rcpt-1', actorId: 'actor-reviewer', actorLabel: '甲方评审', action: 'approved', note: 'ods 与 source_snapshot 边界清晰，行数核验通过。', revision: 2, stale: false, createdAt: '2026-12-22T16:00:00Z' }],
        cl_window: [{ id: 'rcpt-2', actorId: 'actor-acceptance', actorLabel: ACC, action: 'approved', note: '初版排期已确认，待核对过夜灰度提案。', revision: 1, stale: true, createdAt: '2026-12-19T09:15:00Z' }],
      },
      attachments: [
        { id: 'att-demo-shot', boardId: 'board-q2-core', targetId: 'delivery_v2', filename: 'canary-arch-snapshot.png', contentType: 'image/png', sizeBytes: 42860, sha256: '3a7bd3e2360a3d29eea436fcfb7e44c735d117c42d1c1835420b6b9942dd4f1b', actorId: 'actor-delivery', actorLabel: DELIV, createdAt: '2026-12-22T15:10:00Z', url: '/api/boards/board-q2-core/attachments/att-demo-shot' },
        { id: 'att-demo-csv', boardId: 'board-q2-core', targetId: 'verify_sync', filename: 'reconcile-run-20261222.csv', contentType: 'text/csv', sizeBytes: DEMO_CSV.length, sha256: '81f3c2d9a01e6b21a5e10927c4427a1d882f9d4c2a1b3e5f7c9d0e1a2b3c4d5e', actorId: 'actor-tech', actorLabel: TECH, createdAt: '2026-12-22T14:08:00Z', url: '/api/boards/board-q2-core/attachments/att-demo-csv' },
      ],
      comments: [
        cmt('cmt-1', 'board-q2-core', 'schedule', 2, 'actor-acceptance', ACC, '接口实现进度稳定，已附灰度架构压测截图与核心表对账明细，建议 W5 前复核。', '2026-12-22T14:20:00Z', { attachmentIds: ['att-demo-shot', 'att-demo-csv'] }),
        cmt('cmt-2', 'board-q2-core', 'schedule', 2, 'actor-delivery', DELIV, '周五晚完成回滚演练后，我会直接更新集成验证排期。', '2026-12-22T16:05:00Z', { parentId: 'cmt-1' }),
        cmt('cmt-3', 'board-q2-core', 'cl_window', 2, 'actor-tech', TECH, '赞同先保持 10% 灰度过夜，值班表我今晚补全。', '2026-12-22T17:02:00Z'),
        cmt('cmt-4', 'board-q2-core', 'delivery_v2', 2, 'actor-delivery', DELIV, 'rollback-v2.sh 已在预发验证通过，digest 与包内一致，附预发架构延迟截图。', '2026-12-22T15:18:00Z', { status: 'resolved', resolvedBy: TECH, resolvedAt: '2026-12-22T18:10:00Z', attachmentIds: ['att-demo-shot'] }),
        cmt('cmt-5', 'board-q2-core', 'verify_sync', 2, 'actor-acceptance', ACC, '前两项已附实测 CSV 明细与截图，回滚演练项预计周四晚补录。', '2026-12-22T16:30:00Z', { attachmentIds: ['att-demo-shot', 'att-demo-csv'] }),
      ],
      createdAt: '2026-12-18T10:00:00Z', updatedAt: '2026-12-22T18:10:00Z',
    },
    {
      id: 'board-billing', project: 'default', currentRevision: 1, draftVersion: 1, hasUnpublishedChanges: false, lastEventId: 4,
      draftDoc: clone(BILLING_DOC_V1), snapshots: { 1: clone(BILLING_DOC_V1) },
      revisions: [{ revision: 1, revisionId: 'rev-bil-1', changelog: '首次发布计费引擎迁移评审基线', actorLabel: DELIV, createdAt: '2026-12-21T09:30:00Z' }],
      actionStates: { bil_base: { status: 'done', updatedAt: '2026-12-21T12:00:00Z' }, bil_shadow: { status: 'in_progress', updatedAt: '2026-12-22T09:30:00Z' }, bil_read: { status: 'todo', updatedAt: '2026-12-22T09:30:00Z' }, bil_archive: { status: 'todo', updatedAt: '2026-12-22T09:30:00Z' } },
      verifications: {
        ver_bil_parity: { observed: '99.98% (2 条跨时区边界)', status: 'failed', evidenceRef: 'diff-report-1222', actorLabel: ACC, updatedAt: '2026-12-22T13:15:00Z' },
        ver_bil_latency: { observed: '+6 ms', status: 'passed', evidenceRef: 'latency-trace-1222', actorLabel: DELIV, updatedAt: '2026-12-22T13:20:00Z' },
      },
      receipts: {}, attachments: [],
      comments: [cmt('cmt-bil-1', 'board-billing', 'bil_verify', 1, 'actor-acceptance', ACC, '剩余 2 条边界记录来自跨时区优惠券抵扣，已在 rc2 修复待重跑。', '2026-12-22T13:15:00Z')],
      createdAt: '2026-12-21T09:30:00Z', updatedAt: '2026-12-22T13:20:00Z',
    },
  ];
  private filePayloads = new Map<string, Blob>();
  private understood = new Map<string, CardUnderstandingState>();
  private cachedDemoPng: string | null = null;

  private find(id: string): DemoBoardRecord { const b = this.boards.find((x) => x.id === id); if (!b) throw new Error(`Board not found: ${id}`); return b; }
  private bump(b: DemoBoardRecord): string { b.lastEventId += 1; return (b.updatedAt = nowIso()); }

  getSession(): SessionInfo { return { actor: { id: 'actor-tech', label: TECH, email: 'tech@demo.invalid' } }; }
  listBoards(): BoardSummary[] {
    return this.boards.map((b) => ({
      id: b.id, project: b.project, title: b.draftDoc.title, summary: b.draftDoc.summary, owner: b.draftDoc.owner, dueDate: b.draftDoc.dueDate,
      currentRevision: b.currentRevision, hasDraft: true, hasUnpublishedChanges: b.hasUnpublishedChanges, draftVersion: b.draftVersion,
      cardCount: b.draftDoc.cards.length, pulse: computePulse(b.draftDoc, b.actionStates, b.verifications, b.receipts, b.comments), updatedAt: b.updatedAt,
    }));
  }
  markUnderstanding(id: string, cardId: string, key: string, understood: boolean): CardUnderstandingState {
    const { id: actorId, label } = this.getSession().actor;
    const state = { key, people: understood ? [{ actorId, label, createdAt: nowIso() }] : [] };
    this.understood.set(JSON.stringify([id, cardId, key]), state);
    return state;
  }
  getBoard(id: string, ref: BoardRef = 'draft'): BoardDetail {
    const b = this.find(id), isDraft = ref === 'draft', rev = typeof ref === 'number' ? ref : b.currentRevision;
    const doc = clone(isDraft ? b.draftDoc : (b.snapshots[rev] ?? b.snapshots[b.currentRevision] ?? b.draftDoc));
    const commentCounts: Record<string, number> = {};
    for (const c of b.comments) commentCounts[c.targetId] = (commentCounts[c.targetId] ?? 0) + 1;
    return {
      id: b.id, project: b.project, ref, revision: rev, currentRevision: b.currentRevision,
      revisionId: isDraft ? null : (b.revisions.find((r) => r.revision === rev)?.revisionId ?? null), document: doc,
      understandings: Object.fromEntries(doc.cards.map((card) => { const k = JSON.stringify(card); return [card.id, this.understood.get(JSON.stringify([id, card.id, k])) ?? { key: k, people: [] }]; })),
      pulse: computePulse(doc, b.actionStates, b.verifications, b.receipts, b.comments),
      actionStates: clone(b.actionStates), verifications: clone(b.verifications), receipts: clone(b.receipts),
      comments: clone(b.comments), commentCounts, attachments: clone(b.attachments), revisions: clone(b.revisions), history: [],
      draftMeta: { baseRevision: b.currentRevision, draftVersion: b.draftVersion, hasUnpublishedChanges: b.hasUnpublishedChanges, actorLabel: TECH, updatedAt: b.updatedAt },
      createdBy: { id: 'actor-delivery', label: DELIV }, recipients: [{ id: 'actor-tech', label: TECH }, { id: 'actor-acceptance', label: ACC }],
      canInteract: !isDraft && !(typeof ref === 'number' && ref < b.currentRevision), createdAt: b.createdAt, updatedAt: b.updatedAt,
    };
  }
  ping(id: string): PingResponse { const { currentRevision, draftVersion, hasUnpublishedChanges, lastEventId, updatedAt } = this.find(id); return { currentRevision, draftVersion, hasUnpublishedChanges, lastEventId, updatedAt }; }
  publish(id: string, changelog?: string): BoardDetail {
    const b = this.find(id), nextRev = b.currentRevision + 1, ts = this.bump(b);
    b.currentRevision = nextRev; b.hasUnpublishedChanges = false; b.snapshots[nextRev] = clone(b.draftDoc);
    b.revisions.unshift({ revision: nextRev, revisionId: `rev-${b.id}-${nextRev}`, changelog: changelog?.trim() || `发布版本 v${nextRev}`, actorLabel: TECH, createdAt: ts });
    return this.getBoard(id, 'published');
  }
  rollback(id: string, targetRevision: number): BoardDetail {
    const b = this.find(id), snap = b.snapshots[targetRevision];
    if (!snap) throw new Error(`Revision v${targetRevision} not found`);
    b.draftDoc = clone(snap); b.draftVersion += 1; b.hasUnpublishedChanges = true; this.bump(b);
    return this.getBoard(id, 'draft');
  }
  recordReceipt(id: string, p: { revision: number; targetId: string; action: ReceiptAction; note?: string; actionStatus?: ActionStatus }, activeRef: BoardRef): BoardDetail {
    const b = this.find(id);
    const clause = b.draftDoc.cards.flatMap((c) => (c.type === 'agreement' ? (c.clauses ?? []) : [])).find((x) => x.id === p.targetId);
    if (clause && !canSignClause(clause, this.getSession().actor.id)) throw new Error('只能提交本人的指定回执');
    const ts = this.bump(b);
    if (p.actionStatus) b.actionStates[p.targetId] = { status: p.actionStatus, note: p.note, updatedAt: ts };
    const receipt: Receipt = { id: `rcpt-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`, actorId: 'actor-tech', actorLabel: TECH, action: p.action, note: p.note?.trim() || undefined, actionStatus: p.actionStatus, revision: p.revision || b.currentRevision, stale: false, createdAt: ts };
    b.receipts[p.targetId] = [receipt, ...(b.receipts[p.targetId] ?? []).filter((r) => r.actorId !== receipt.actorId)];
    return this.getBoard(id, activeRef);
  }
  recordVerification(id: string, p: { revision: number; entryId: string; status: VerificationStatus; observed?: string; evidenceRef?: string }, activeRef: BoardRef): BoardDetail {
    const b = this.find(id), ts = this.bump(b);
    b.verifications[p.entryId] = { status: p.status, observed: p.observed ?? '', evidenceRef: p.evidenceRef ?? '', actorLabel: TECH, updatedAt: ts };
    return this.getBoard(id, activeRef);
  }
  addComment(id: string, p: { revision: number; targetId: string; parentId?: string; body: string; attachmentIds?: string[] }): CommentItem {
    const b = this.find(id), ts = this.bump(b);
    const item = cmt(`cmt-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`, b.id, p.targetId, p.revision || b.currentRevision, 'actor-tech', TECH, p.body.trim(), ts, { parentId: p.parentId ?? null, attachmentIds: p.attachmentIds ? [...p.attachmentIds] : [] });
    b.comments.push(item);
    return clone(item);
  }
  uploadAttachment(id: string, file: File, targetId?: string): BoardAttachment {
    const b = this.find(id), ts = this.bump(b), attId = `att-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`, url = `/api/boards/${encodeURIComponent(b.id)}/attachments/${attId}`;
    const att: BoardAttachment = { id: attId, boardId: b.id, targetId: targetId || '_board', filename: file.name || 'attachment.bin', contentType: file.type || 'application/octet-stream', sizeBytes: file.size, sha256: `demo-${attId}`, actorId: 'actor-tech', actorLabel: TECH, createdAt: ts, url };
    this.filePayloads.set(url, file); b.attachments.unshift(att);
    return clone(att);
  }
  async resolveAttachmentBlobUrl(url: string): Promise<string> {
    const stored = this.filePayloads.get(url);
    if (stored) return URL.createObjectURL(stored);
    if (url.endsWith('/att-demo-shot')) return (this.cachedDemoPng ??= createDemoArchitecturePng());
    if (url.endsWith('/att-demo-csv')) return URL.createObjectURL(new Blob([DEMO_CSV], { type: 'text/csv;charset=utf-8' }));
    throw new Error('Demo 附件不存在');
  }
  resolveComment(id: string, p: { commentId: string; status: 'resolved' | 'open' }): CommentItem {
    const b = this.find(id), target = b.comments.find((c) => c.id === p.commentId);
    if (!target) throw new Error('Comment not found');
    const ts = this.bump(b);
    target.status = p.status; target.resolvedBy = p.status === 'resolved' ? TECH : null; target.resolvedAt = p.status === 'resolved' ? ts : null;
    return clone(target);
  }
}

export const demoStore = new DemoStore();
