import type {
  ActionCardData,
  ActionStatus,
  AgreementCardData,
  BoardAttachment,
  BoardDetail,
  BoardDocument,
  BoardRef,
  BoardSummary,
  CommentItem,
  CreatedShare,
  PingResponse,
  Pulse,
  Receipt,
  ReceiptAction,
  SessionInfo,
  ShareItem,
  VerificationCardData,
  VerificationStatus,
} from '../types/board';

interface DemoBoardRecord {
  id: string;
  project: string;
  currentRevision: number;
  draftVersion: number;
  hasUnpublishedChanges: boolean;
  lastEventId: number;
  draftDoc: BoardDocument;
  snapshots: Record<number, BoardDocument>;
  revisions: Array<{
    revision: number;
    revisionId: string;
    changelog: string;
    actorLabel: string;
    createdAt: string;
  }>;
  actionStates: Record<string, { status: ActionStatus; note?: string; updatedAt: string }>;
  verifications: Record<
    string,
    {
      observed: string;
      status: VerificationStatus;
      evidenceRef?: string;
      actorLabel: string;
      updatedAt: string;
    }
  >;
  receipts: Record<string, Receipt[]>;
  comments: CommentItem[];
  attachments: BoardAttachment[];
  shares: ShareItem[];
  createdAt: string;
  updatedAt: string;
}

const DEMO_CSV_CONTENT = [
  'table_name,ods_rows,snapshot_rows,diff,checked_at',
  'core_orders,14829010,14829010,0,2026-12-22T14:05:12Z',
  'core_accounts,2391405,2391405,0,2026-12-22T14:05:14Z',
  'core_ledgers,89104220,89104220,0,2026-12-22T14:05:19Z',
  'auth_sessions,612880,612880,0,2026-12-22T14:05:21Z',
  'manifest_checkpoints,64,64,0,2026-12-22T14:05:22Z',
].join('\n');

// Minimal 1x1 dark PNG fallback if canvas is unavailable
const FALLBACK_DARK_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

function createDemoArchitecturePngDataUrl(): string {
  if (typeof document === 'undefined') return FALLBACK_DARK_PNG;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 880;
    canvas.height = 500;
    const ctx = canvas.getContext('2d');
    if (!ctx) return FALLBACK_DARK_PNG;

    // Background
    ctx.fillStyle = '#0E1012';
    ctx.fillRect(0, 0, 880, 500);

    // Subtle grid lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
    ctx.lineWidth = 1;
    for (let x = 40; x < 880; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, 500);
      ctx.stroke();
    }
    for (let y = 40; y < 500; y += 40) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(880, y + 0.5);
      ctx.stroke();
    }

    // Header label
    ctx.fillStyle = '#E8EAEE';
    ctx.font = '500 18px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.fillText('Canary Architecture & Latency Snapshot · v2.1-rc1', 36, 46);
    ctx.fillStyle = '#8B909A';
    ctx.font = '13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText('prod-canary  |  2,000 RPS  |  P99 142ms  |  0 diff (64/64 tables)', 36, 70);

    // Divider
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.beginPath();
    ctx.moveTo(36, 88.5);
    ctx.lineTo(844, 88.5);
    ctx.stroke();

    // Draw architecture nodes
    const drawNode = (
      x: number,
      y: number,
      w: number,
      h: number,
      title: string,
      sub: string,
      active = false,
    ) => {
      ctx.fillStyle = '#161920';
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 8);
      ctx.fill();
      ctx.strokeStyle = active ? 'rgba(94, 106, 210, 0.85)' : 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = active ? 1.5 : 1;
      ctx.stroke();

      ctx.fillStyle = '#E8EAEE';
      ctx.font = '500 14px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
      ctx.fillText(title, x + 16, y + 30);
      ctx.fillStyle = '#8B909A';
      ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(sub, x + 16, y + 52);
    };

    drawNode(36, 122, 184, 72, 'Auth Gateway', 'Dual-Key · 10% canary', true);
    drawNode(262, 122, 184, 72, 'Sync Worker', 'Idempotent batching');
    drawNode(488, 114, 178, 56, 'Redshift ODS', '64 tables · 0 diff');
    drawNode(488, 186, 178, 56, 'Snapshot S3', '7d rollback window');
    drawNode(706, 146, 138, 64, 'v2.0 Rollback', '< 120s switch');

    // Connectors
    ctx.strokeStyle = '#6E737D';
    ctx.lineWidth = 1.4;
    const drawArrow = (x1: number, y1: number, x2: number, y2: number, dashed = false) => {
      ctx.save();
      if (dashed) ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = '#6E737D';
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - 7, y2 - 4);
      ctx.lineTo(x2 - 7, y2 + 4);
      ctx.closePath();
      ctx.fill();
    };

    drawArrow(220, 158, 262, 158);
    drawArrow(446, 146, 488, 142);
    drawArrow(446, 170, 488, 214);
    drawArrow(666, 142, 706, 172, true);
    drawArrow(666, 214, 706, 186, true);

    // Latency chart panel
    ctx.fillStyle = '#111317';
    ctx.beginPath();
    ctx.roundRect(40, 274, 802, 186, 8);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#E8EAEE';
    ctx.font = '500 13px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.fillText('P99 Latency Trace (ms) · Target < 160ms', 60, 302);
    ctx.fillStyle = '#8B909A';
    ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText('avg 128ms   p95 136ms   p99 142ms', 580, 302);

    // Threshold dashed line (160ms)
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(60, 336.5);
    ctx.lineTo(820, 336.5);
    ctx.stroke();
    ctx.restore();

    // P99 curve in single R3-B indigo accent
    const points = [
      138, 134, 141, 136, 132, 139, 142, 137, 135, 140, 133, 136, 141, 138, 134, 139, 142, 137,
    ];
    ctx.strokeStyle = '#5E6AD2';
    ctx.lineWidth = 2;
    ctx.beginPath();
    points.forEach((val, idx) => {
      const px = 64 + idx * ((750) / (points.length - 1));
      const py = 436 - ((val - 100) / 80) * 116;
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();

    return canvas.toDataURL('image/png');
  } catch {
    return FALLBACK_DARK_PNG;
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function computePulse(
  doc: BoardDocument,
  actionStates: DemoBoardRecord['actionStates'],
  verifications: DemoBoardRecord['verifications'],
  receipts: DemoBoardRecord['receipts'],
  comments: CommentItem[],
): Pulse {
  const actionSummary = { total: 0, done: 0, inProgress: 0, blocked: 0, todo: 0 };
  const verificationSummary = { total: 0, passed: 0, failed: 0, blocked: 0, untested: 0 };
  const agreementSummary = { total: 0, approved: 0, changesRequested: 0, pending: 0 };
  let staleReceiptCount = 0;

  for (const card of doc.cards) {
    if (card.type === 'action') {
      for (const item of card.items) {
        actionSummary.total += 1;
        const status = actionStates[item.id]?.status ?? item.defaultStatus ?? 'todo';
        if (status === 'done') actionSummary.done += 1;
        else if (status === 'in_progress') actionSummary.inProgress += 1;
        else if (status === 'blocked') actionSummary.blocked += 1;
        else actionSummary.todo += 1;
      }
    } else if (card.type === 'verification') {
      for (const entry of card.entries) {
        verificationSummary.total += 1;
        const status = verifications[entry.id]?.status ?? entry.status ?? 'untested';
        if (status === 'passed') verificationSummary.passed += 1;
        else if (status === 'failed') verificationSummary.failed += 1;
        else if (status === 'blocked') verificationSummary.blocked += 1;
        else verificationSummary.untested += 1;
      }
    } else if (card.type === 'agreement') {
      for (const clause of card.clauses ?? []) {
        agreementSummary.total += 1;
        const list = receipts[clause.id] ?? [];
        const latest = list[0];
        if (latest?.stale) staleReceiptCount += 1;
        if (!latest || latest.stale) {
          agreementSummary.pending += 1;
        } else if (latest.action === 'approved' || latest.action === 'accepted' || latest.action === 'waived') {
          agreementSummary.approved += 1;
        } else if (latest.action === 'changes_requested') {
          agreementSummary.changesRequested += 1;
        } else {
          agreementSummary.pending += 1;
        }
      }
    }
  }

  const openCommentCount = comments.filter((c) => !c.parentId && c.status === 'open').length;

  const blockers: string[] = [];
  if (agreementSummary.changesRequested > 0) blockers.push(`${agreementSummary.changesRequested} 条约定需修改`);
  if (agreementSummary.pending > 0) blockers.push(`${agreementSummary.pending} 条约定待确认`);
  if (verificationSummary.failed > 0) blockers.push(`${verificationSummary.failed} 项核验未通过`);
  if (verificationSummary.blocked > 0) blockers.push(`${verificationSummary.blocked} 项核验阻塞`);
  if (verificationSummary.untested > 0) blockers.push(`${verificationSummary.untested} 项待核验`);
  if (actionSummary.blocked > 0) blockers.push(`${actionSummary.blocked} 项行动阻塞`);

  const canSignOff = blockers.length === 0 && staleReceiptCount === 0;
  const headline = canSignOff
    ? '满足签收基线 · 全部约定与核验已对齐'
    : `暂不能签收 · ${blockers.slice(0, 2).join(' · ')}`;

  return {
    canSignOff,
    headline,
    actionSummary,
    verificationSummary,
    agreementSummary,
    openCommentCount,
    staleReceiptCount,
  };
}

function buildCommentCounts(comments: CommentItem[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const comment of comments) {
    counts[comment.targetId] = (counts[comment.targetId] ?? 0) + 1;
  }
  return counts;
}

const Q2_DOC_V2: BoardDocument = {
  title: '核心平台 Q2 交付',
  summary: '端到端交付追踪与双侧核验看板',
  project: 'default',
  owner: '技术负责人',
  dueDate: '12/26',
  cards: [
    {
      id: 'schedule',
      type: 'action',
      title: '阶段排期与行动项',
      subtitle: 'W1–W8 排期',
      span: 'full',
      defaultView: 'gantt',
      timeScale: ['W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'W7', 'W8'],
      todayMarker: 'W4',
      items: [
        {
          id: 'act_arch',
          title: '架构评审与契约冻结',
          owner: '技术负责人',
          period: 'W1–W2',
          start: 1,
          end: 2,
          dueDate: '12/20',
          dependsOn: [],
          agreementRef: 'cl_schema',
          defaultStatus: 'done',
        },
        {
          id: 'act_api',
          title: '核心接口实现与压测',
          owner: '交付负责人',
          period: 'W2–W5',
          start: 2,
          end: 5,
          dueDate: '12/23',
          dependsOn: ['act_arch'],
          agreementRef: 'cl_schema',
          defaultStatus: 'in_progress',
        },
        {
          id: 'act_verify',
          title: '双侧集成验证与回滚演练',
          owner: '验收负责人',
          period: 'W5–W6',
          start: 5,
          end: 6,
          dueDate: '12/25',
          dependsOn: ['act_api'],
          agreementRef: 'cl_window',
          defaultStatus: 'todo',
        },
        {
          id: 'act_canary',
          title: '灰度发布与值班巡检',
          owner: '联合确认',
          period: 'W7–W8',
          start: 7,
          end: 8,
          dueDate: '12/26',
          dependsOn: ['act_verify'],
          agreementRef: 'cl_window',
          defaultStatus: 'todo',
        },
      ],
    },
    {
      id: 'terms',
      type: 'agreement',
      title: '验收约定与范围边界',
      subtitle: '现行条款 · 2 项',
      span: 'wide',
      markdown: '所有生产切换需在对应 Revision 下完成双侧核验与具名回执，条款变更通过提案评审后生效。',
      clauses: [
        {
          id: 'cl_schema',
          title: 'Schema 分层契约确认',
          condition: '明确 ods 与 source_snapshot 分层职责，保留 7 天回滚窗口及自动校验基线。',
          requiredEvidence: 'Schema 规划说明与全量表行数核验记录',
          proposed: null,
          requiredApprovers: ['甲方评审'],
        },
        {
          id: 'cl_window',
          title: '灰度发版窗口与值班策略',
          condition: '12/26 22:00 低峰启动 10% 灰度，持续观察 2 小时无 P99 抖动后放量至 100%。',
          requiredEvidence: '回滚演练脚本结果与值班通讯录确认',
          proposed: {
            condition: '建议先在 12/26 晚保持 10% 灰度过夜，次日早高峰复核延迟指标后再全量切换。',
            rationale: '降低低峰流量样本不足导致的误判风险',
          },
          requiredApprovers: ['技术负责人', '验收负责人'],
        },
      ],
    },
    {
      id: 'delivery_v2',
      type: 'deliverable',
      title: '生产交付说明',
      subtitle: 'v2.1-rc1',
      span: 'narrow',
      versionLabel: '2026.12.22-rc1',
      diffSummary: '补全 manifest 目录结构说明与一键回滚脚本校验摘要',
      markdown: `### 灰度切流与回滚架构

\`\`\`mermaid
flowchart TD
  GW["认证网关 v2.1"] --> KEY["双秘钥轮换校验"]
  KEY --> SYNC["Sync Worker 幂等"]
  SYNC --> ODS["Redshift ODS 层"]
  SYNC --> SNAP["Snapshot 快照层"]
  ODS -. 120s 一键回切 .-> RB["v2.0 稳定镜像"]
\`\`\`

### 目录与部署约束

\`\`\`text
s3://prod-release/core-v2/
├── incoming/
├── manifest/
│   └── checksums.json
└── rollback.sh
\`\`\`

| 变更项 | 影响范围 | 兼容策略 |
| --- | --- | --- |
| 令牌轮换网关 | Auth API | 双秘钥平滑过渡 |
| 批量校验管线 | Sync Worker | 幂等键去重 |`,
      artifacts: [
        {
          id: 'pkg_prod',
          name: 'core-platform-v2.1-rc1.tar.gz',
          digest: 'sha256:9f86d081884c',
          kind: 'archive',
          description: '生产构建产物与 manifest 清单',
        },
        {
          id: 'script_rollback',
          name: 'rollback-v2.sh',
          digest: 'sha256:4b227777d4dd',
          kind: 'script',
          description: '120 秒内恢复至 v2.0 稳定镜像',
        },
        {
          id: 'reconcile_csv',
          name: 'reconcile-run-20261222.csv',
          digest: 'sha256:81f3c2d9a01e',
          kind: 'report',
          description: '64 张核心表双侧行数核验明细',
          uri: '/api/boards/board-q2-core/attachments/att-demo-csv',
        },
      ],
      coversAgreements: ['cl_schema', 'cl_window'],
    },
    {
      id: 'verify_sync',
      type: 'verification',
      title: '双侧核验与实配对账',
      subtitle: 'prod 环境 · 3 项',
      span: 'full',
      environment: 'prod-canary',
      targetVersion: '2026.12.22-rc1',
      method: 'Redshift 双侧行数一致率与网关压测延迟核验',
      entries: [
        {
          id: 'ver_rows',
          subject: '全量核心表行数一致率',
          agreementRef: 'cl_schema',
          deliverableRef: 'delivery_v2',
          expected: '64/64 表 0 差异',
          observed: '64/64 表 0 差异',
          status: 'passed',
          evidenceRef: 'reconcile-run-20261222.csv',
        },
        {
          id: 'ver_latency',
          subject: '认证网关 P99 响应延迟',
          agreementRef: 'cl_schema',
          deliverableRef: 'delivery_v2',
          expected: '< 160 ms @ 2k RPS',
          observed: '142 ms @ 2k RPS',
          status: 'passed',
          evidenceRef: 'canary-arch-snapshot.png',
        },
        {
          id: 'ver_rollback',
          subject: '回滚演练与告警通道恢复',
          agreementRef: 'cl_window',
          deliverableRef: 'delivery_v2',
          expected: '120 秒内恢复且 0 丢单',
          observed: '',
          status: 'untested',
          evidenceRef: '',
        },
      ],
    },
  ],
};

const Q2_DOC_V1: BoardDocument = (() => {
  const doc = clone(Q2_DOC_V2);
  const deliv = doc.cards.find((c) => c.id === 'delivery_v2');
  if (deliv && deliv.type === 'deliverable') {
    deliv.subtitle = 'v2.0-rc0';
    deliv.versionLabel = '2026.12.18-rc0';
    deliv.diffSummary = '初始架构基线交付包';
  }
  const terms = doc.cards.find((c) => c.id === 'terms') as AgreementCardData | undefined;
  if (terms?.clauses?.[1]) {
    terms.clauses[1].proposed = null;
  }
  return doc;
})();

const BILLING_DOC_V1: BoardDocument = {
  title: '计费引擎迁移评审',
  summary: '阶梯计价双写核验与只读切流评审',
  project: 'default',
  owner: '交付负责人',
  dueDate: '12/30',
  cards: [
    {
      id: 'bil_schedule',
      type: 'action',
      title: '迁移阶段排期',
      subtitle: 'W1–W8 排期',
      span: 'full',
      defaultView: 'gantt',
      timeScale: ['W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'W7', 'W8'],
      todayMarker: 'W4',
      items: [
        {
          id: 'bil_base',
          title: '历史 12 期账单对账基线',
          owner: '交付负责人',
          period: 'W1–W3',
          start: 1,
          end: 3,
          dueDate: '12/21',
          defaultStatus: 'done',
        },
        {
          id: 'bil_shadow',
          title: '双写流量比对与差异收敛',
          owner: '验收负责人',
          period: 'W3–W5',
          start: 3,
          end: 5,
          dueDate: '12/26',
          defaultStatus: 'in_progress',
        },
        {
          id: 'bil_read',
          title: '读链路 10% 灰度切流',
          owner: '技术负责人',
          period: 'W5–W6',
          start: 5,
          end: 6,
          dueDate: '12/28',
          defaultStatus: 'todo',
        },
        {
          id: 'bil_archive',
          title: '旧库只读归档下线',
          owner: '联合确认',
          period: 'W7–W8',
          start: 7,
          end: 8,
          dueDate: '12/30',
          defaultStatus: 'todo',
        },
      ],
    } as ActionCardData,
    {
      id: 'bil_terms',
      type: 'agreement',
      title: '封账边界与切流约定',
      subtitle: '现行条款 · 1 项',
      span: 'wide',
      markdown: '月度封账窗口前后 24 小时禁止无回切预案的写入切换。',
      clauses: [
        {
          id: 'cl_bil_parity',
          title: '双写账单一致率门禁',
          condition: '连续 72 小时双写金额差异率为 0%，且跨时区优惠券边界用例全部覆盖。',
          requiredEvidence: '双写对账日报与财务复核签字',
          proposed: null,
          requiredApprovers: ['财务侧', '交付负责人'],
        },
      ],
    },
    {
      id: 'bil_deliverable',
      type: 'deliverable',
      title: '双写引擎发布包',
      subtitle: 'v1.4-rc2',
      span: 'narrow',
      versionLabel: '2026.12.23-rc2',
      diffSummary: '修复跨时区优惠券抵扣舍入偏差',
      markdown: `### 关键变更

- 统一使用 \`Decimal(18, 6)\` 中间精度，仅在出账汇总行执行四舍五入
- 新增幂等扣费死信队列自动告警`,
      artifacts: [
        {
          id: 'bil_pkg',
          name: 'billing-engine-1.4-rc2.zip',
          digest: 'sha256:e3b0c44298fc',
          kind: 'archive',
          description: '计费核心引擎与迁移脚本',
        },
      ],
    },
    {
      id: 'bil_verify',
      type: 'verification',
      title: '账单双写核验记录',
      subtitle: 'staging-shadow',
      span: 'full',
      environment: 'staging-shadow',
      targetVersion: '2026.12.23-rc2',
      method: '生产镜像流量 30% 双写比对',
      entries: [
        {
          id: 'ver_bil_parity',
          subject: '账单金额一致率',
          expected: '100% (0 差异)',
          observed: '99.98% (2 条跨时区边界)',
          status: 'failed',
          evidenceRef: 'diff-report-1222',
        },
        {
          id: 'ver_bil_latency',
          subject: '切流延迟增量',
          expected: '< +20 ms',
          observed: '+6 ms',
          status: 'passed',
          evidenceRef: 'latency-trace-1222',
        },
      ],
    } as VerificationCardData,
  ],
};

class DemoStore {
  private boards: DemoBoardRecord[];
  private filePayloads = new Map<string, Blob>();
  private cachedDemoPngDataUrl: string | null = null;

  constructor() {
    this.boards = [
      {
        id: 'board-q2-core',
        project: 'default',
        currentRevision: 2,
        draftVersion: 3,
        hasUnpublishedChanges: true,
        lastEventId: 12,
        draftDoc: clone(Q2_DOC_V2),
        snapshots: {
          1: clone(Q2_DOC_V1),
          2: clone(Q2_DOC_V2),
        },
        revisions: [
          {
            revision: 2,
            revisionId: 'rev-q2-2',
            changelog: '补充生产交付 manifest 目录说明与灰度窗口提案',
            actorLabel: '技术负责人',
            createdAt: '2026-12-22T15:30:00Z',
          },
          {
            revision: 1,
            revisionId: 'rev-q2-1',
            changelog: '初始化 Q2 核心平台交付与排期基线',
            actorLabel: '技术负责人',
            createdAt: '2026-12-18T10:00:00Z',
          },
        ],
        actionStates: {
          act_arch: { status: 'done', updatedAt: '2026-12-20T18:00:00Z' },
          act_api: { status: 'in_progress', updatedAt: '2026-12-22T11:20:00Z' },
          act_verify: { status: 'todo', updatedAt: '2026-12-22T11:20:00Z' },
          act_canary: { status: 'todo', updatedAt: '2026-12-22T11:20:00Z' },
        },
        verifications: {
          ver_rows: {
            observed: '64/64 表 0 差异',
            status: 'passed',
            evidenceRef: 'reconcile-run-20261222.csv',
            actorLabel: '技术负责人',
            updatedAt: '2026-12-22T14:10:00Z',
          },
          ver_latency: {
            observed: '142 ms @ 2k RPS',
            status: 'passed',
            evidenceRef: 'canary-arch-snapshot.png',
            actorLabel: '交付负责人',
            updatedAt: '2026-12-22T16:40:00Z',
          },
          ver_rollback: {
            observed: '',
            status: 'untested',
            evidenceRef: '',
            actorLabel: '验收负责人',
            updatedAt: '2026-12-22T16:40:00Z',
          },
        },
        receipts: {
          cl_schema: [
            {
              id: 'rcpt-1',
              actorId: 'actor-reviewer',
              actorLabel: '甲方评审',
              action: 'approved',
              note: 'ods 与 source_snapshot 边界清晰，行数核验通过。',
              revision: 2,
              stale: false,
              createdAt: '2026-12-22T16:00:00Z',
            },
          ],
          cl_window: [
            {
              id: 'rcpt-2',
              actorId: 'actor-acceptance',
              actorLabel: '验收负责人',
              action: 'approved',
              note: '初版排期已确认，待核对过夜灰度提案。',
              revision: 1,
              stale: true,
              createdAt: '2026-12-19T09:15:00Z',
            },
          ],
        },
        attachments: [
          {
            id: 'att-demo-shot',
            boardId: 'board-q2-core',
            targetId: 'delivery_v2',
            filename: 'canary-arch-snapshot.png',
            contentType: 'image/png',
            sizeBytes: 42860,
            sha256: '3a7bd3e2360a3d29eea436fcfb7e44c735d117c42d1c1835420b6b9942dd4f1b',
            actorId: 'actor-delivery',
            actorLabel: '交付负责人',
            createdAt: '2026-12-22T15:10:00Z',
            url: '/api/boards/board-q2-core/attachments/att-demo-shot',
          },
          {
            id: 'att-demo-csv',
            boardId: 'board-q2-core',
            targetId: 'verify_sync',
            filename: 'reconcile-run-20261222.csv',
            contentType: 'text/csv',
            sizeBytes: DEMO_CSV_CONTENT.length,
            sha256: '81f3c2d9a01e6b21a5e10927c4427a1d882f9d4c2a1b3e5f7c9d0e1a2b3c4d5e',
            actorId: 'actor-tech',
            actorLabel: '技术负责人',
            createdAt: '2026-12-22T14:08:00Z',
            url: '/api/boards/board-q2-core/attachments/att-demo-csv',
          },
        ],
        comments: [
          {
            id: 'cmt-1',
            boardId: 'board-q2-core',
            targetId: 'schedule',
            parentId: null,
            revision: 2,
            body: '接口实现进度稳定，已附灰度架构压测截图与核心表对账明细，建议 W5 前复核。',
            actorId: 'actor-acceptance',
            actorLabel: '验收负责人',
            status: 'open',
            resolvedBy: null,
            resolvedAt: null,
            attachmentIds: ['att-demo-shot', 'att-demo-csv'],
            createdAt: '2026-12-22T14:20:00Z',
          },
          {
            id: 'cmt-2',
            boardId: 'board-q2-core',
            targetId: 'schedule',
            parentId: 'cmt-1',
            revision: 2,
            body: '周五晚完成回滚演练后，我会直接更新集成验证排期。',
            actorId: 'actor-delivery',
            actorLabel: '交付负责人',
            status: 'open',
            resolvedBy: null,
            resolvedAt: null,
            attachmentIds: [],
            createdAt: '2026-12-22T16:05:00Z',
          },
          {
            id: 'cmt-3',
            boardId: 'board-q2-core',
            targetId: 'cl_window',
            parentId: null,
            revision: 2,
            body: '赞同先保持 10% 灰度过夜，值班表我今晚补全。',
            actorId: 'actor-tech',
            actorLabel: '技术负责人',
            status: 'open',
            resolvedBy: null,
            resolvedAt: null,
            attachmentIds: [],
            createdAt: '2026-12-22T17:02:00Z',
          },
          {
            id: 'cmt-4',
            boardId: 'board-q2-core',
            targetId: 'delivery_v2',
            parentId: null,
            revision: 2,
            body: 'rollback-v2.sh 已在预发验证通过，digest 与包内一致，附预发架构延迟截图。',
            actorId: 'actor-delivery',
            actorLabel: '交付负责人',
            status: 'resolved',
            resolvedBy: '技术负责人',
            resolvedAt: '2026-12-22T18:10:00Z',
            attachmentIds: ['att-demo-shot'],
            createdAt: '2026-12-22T15:18:00Z',
          },
          {
            id: 'cmt-5',
            boardId: 'board-q2-core',
            targetId: 'verify_sync',
            parentId: null,
            revision: 2,
            body: '前两项已附实测 CSV 明细与截图，回滚演练项预计周四晚补录。',
            actorId: 'actor-acceptance',
            actorLabel: '验收负责人',
            status: 'open',
            resolvedBy: null,
            resolvedAt: null,
            attachmentIds: ['att-demo-shot', 'att-demo-csv'],
            createdAt: '2026-12-22T16:30:00Z',
          },
        ],
        shares: [
          {
            id: 'share-1',
            boardId: 'board-q2-core',
            recipient: '甲方评审',
            role: 'reviewer',
            createdAt: '2026-12-21T10:00:00Z',
            url: `${window.location.origin}/review#demo-reviewer-token`,
          },
        ],
        createdAt: '2026-12-18T10:00:00Z',
        updatedAt: '2026-12-22T18:10:00Z',
      },
      {
        id: 'board-billing',
        project: 'default',
        currentRevision: 1,
        draftVersion: 1,
        hasUnpublishedChanges: false,
        lastEventId: 4,
        draftDoc: clone(BILLING_DOC_V1),
        snapshots: {
          1: clone(BILLING_DOC_V1),
        },
        revisions: [
          {
            revision: 1,
            revisionId: 'rev-bil-1',
            changelog: '首次发布计费引擎迁移评审基线',
            actorLabel: '交付负责人',
            createdAt: '2026-12-21T09:30:00Z',
          },
        ],
        actionStates: {
          bil_base: { status: 'done', updatedAt: '2026-12-21T12:00:00Z' },
          bil_shadow: { status: 'in_progress', updatedAt: '2026-12-22T09:30:00Z' },
          bil_read: { status: 'todo', updatedAt: '2026-12-22T09:30:00Z' },
          bil_archive: { status: 'todo', updatedAt: '2026-12-22T09:30:00Z' },
        },
        verifications: {
          ver_bil_parity: {
            observed: '99.98% (2 条跨时区边界)',
            status: 'failed',
            evidenceRef: 'diff-report-1222',
            actorLabel: '验收负责人',
            updatedAt: '2026-12-22T13:15:00Z',
          },
          ver_bil_latency: {
            observed: '+6 ms',
            status: 'passed',
            evidenceRef: 'latency-trace-1222',
            actorLabel: '交付负责人',
            updatedAt: '2026-12-22T13:20:00Z',
          },
        },
        receipts: {},
        attachments: [],
        comments: [
          {
            id: 'cmt-bil-1',
            boardId: 'board-billing',
            targetId: 'bil_verify',
            parentId: null,
            revision: 1,
            body: '剩余 2 条边界记录来自跨时区优惠券抵扣，已在 rc2 修复待重跑。',
            actorId: 'actor-acceptance',
            actorLabel: '验收负责人',
            status: 'open',
            resolvedBy: null,
            resolvedAt: null,
            attachmentIds: [],
            createdAt: '2026-12-22T13:15:00Z',
          },
        ],
        shares: [],
        createdAt: '2026-12-21T09:30:00Z',
        updatedAt: '2026-12-22T13:20:00Z',
      },
    ];
  }

  private find(id: string): DemoBoardRecord {
    const found = this.boards.find((b) => b.id === id);
    if (!found) throw new Error(`Board not found: ${id}`);
    return found;
  }

  getSession(): SessionInfo {
    return {
      actor: {
        id: 'demo-owner',
        label: '技术负责人',
        role: 'owner',
      },
    };
  }

  listBoards(): BoardSummary[] {
    return this.boards.map((b) => {
      const pulse = computePulse(b.draftDoc, b.actionStates, b.verifications, b.receipts, b.comments);
      return {
        id: b.id,
        project: b.project,
        title: b.draftDoc.title,
        summary: b.draftDoc.summary,
        owner: b.draftDoc.owner,
        dueDate: b.draftDoc.dueDate,
        currentRevision: b.currentRevision,
        hasDraft: true,
        hasUnpublishedChanges: b.hasUnpublishedChanges,
        draftVersion: b.draftVersion,
        cardCount: b.draftDoc.cards.length,
        pulse,
        updatedAt: b.updatedAt,
      };
    });
  }

  getBoard(id: string, ref: BoardRef = 'draft'): BoardDetail {
    const b = this.find(id);
    const isDraft = ref === 'draft';
    const resolvedRevision =
      typeof ref === 'number'
        ? ref
        : ref === 'published'
          ? b.currentRevision
          : b.currentRevision;

    const doc = isDraft
      ? clone(b.draftDoc)
      : clone(b.snapshots[resolvedRevision] ?? b.snapshots[b.currentRevision] ?? b.draftDoc);

    const isHistorical = typeof ref === 'number' && ref < b.currentRevision;
    const revMeta = b.revisions.find((r) => r.revision === resolvedRevision);
    const pulse = computePulse(doc, b.actionStates, b.verifications, b.receipts, b.comments);

    return {
      id: b.id,
      project: b.project,
      ref,
      revision: resolvedRevision,
      currentRevision: b.currentRevision,
      revisionId: isDraft ? null : (revMeta?.revisionId ?? null),
      document: doc,
      pulse,
      actionStates: clone(b.actionStates),
      verifications: clone(b.verifications),
      receipts: clone(b.receipts),
      comments: clone(b.comments),
      commentCounts: buildCommentCounts(b.comments),
      attachments: clone(b.attachments),
      revisions: clone(b.revisions),
      history: [],
      draftMeta: {
        baseRevision: b.currentRevision,
        draftVersion: b.draftVersion,
        hasUnpublishedChanges: b.hasUnpublishedChanges,
        actorLabel: '技术负责人',
        updatedAt: b.updatedAt,
      },
      role: 'owner',
      canInteract: !isHistorical,
      createdAt: b.createdAt,
      updatedAt: b.updatedAt,
    };
  }

  ping(id: string): PingResponse {
    const b = this.find(id);
    return {
      currentRevision: b.currentRevision,
      draftVersion: b.draftVersion,
      hasUnpublishedChanges: b.hasUnpublishedChanges,
      lastEventId: b.lastEventId,
      updatedAt: b.updatedAt,
    };
  }

  publish(id: string, changelog?: string): BoardDetail {
    const b = this.find(id);
    const nextRev = b.currentRevision + 1;
    const ts = nowIso();
    b.currentRevision = nextRev;
    b.hasUnpublishedChanges = false;
    b.snapshots[nextRev] = clone(b.draftDoc);
    b.revisions.unshift({
      revision: nextRev,
      revisionId: `rev-${b.id}-${nextRev}`,
      changelog: changelog?.trim() || `发布版本 v${nextRev}`,
      actorLabel: '技术负责人',
      createdAt: ts,
    });
    b.lastEventId += 1;
    b.updatedAt = ts;
    return this.getBoard(id, 'published');
  }

  rollback(id: string, targetRevision: number): BoardDetail {
    const b = this.find(id);
    const snap = b.snapshots[targetRevision];
    if (!snap) throw new Error(`Revision v${targetRevision} not found`);
    b.draftDoc = clone(snap);
    b.draftVersion += 1;
    b.hasUnpublishedChanges = true;
    b.lastEventId += 1;
    b.updatedAt = nowIso();
    return this.getBoard(id, 'draft');
  }

  recordReceipt(
    id: string,
    payload: {
      revision: number;
      targetId: string;
      action: ReceiptAction;
      note?: string;
      actionStatus?: ActionStatus;
    },
    activeRef: BoardRef,
  ): BoardDetail {
    const b = this.find(id);
    const ts = nowIso();
    if (payload.actionStatus) {
      b.actionStates[payload.targetId] = {
        status: payload.actionStatus,
        note: payload.note,
        updatedAt: ts,
      };
    }
    const receipt: Receipt = {
      id: `rcpt-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      actorId: 'demo-owner',
      actorLabel: '技术负责人',
      action: payload.action,
      note: payload.note?.trim() || undefined,
      actionStatus: payload.actionStatus,
      revision: payload.revision || b.currentRevision,
      stale: false,
      createdAt: ts,
    };
    b.receipts[payload.targetId] = [receipt, ...(b.receipts[payload.targetId] ?? [])];
    b.lastEventId += 1;
    b.updatedAt = ts;
    return this.getBoard(id, activeRef);
  }

  recordVerification(
    id: string,
    payload: {
      revision: number;
      entryId: string;
      status: VerificationStatus;
      observed?: string;
      evidenceRef?: string;
    },
    activeRef: BoardRef,
  ): BoardDetail {
    const b = this.find(id);
    const ts = nowIso();
    b.verifications[payload.entryId] = {
      status: payload.status,
      observed: payload.observed ?? '',
      evidenceRef: payload.evidenceRef ?? '',
      actorLabel: '技术负责人',
      updatedAt: ts,
    };
    b.lastEventId += 1;
    b.updatedAt = ts;
    return this.getBoard(id, activeRef);
  }

  addComment(
    id: string,
    payload: {
      revision: number;
      targetId: string;
      parentId?: string;
      body: string;
      attachmentIds?: string[];
    },
  ): CommentItem {
    const b = this.find(id);
    const ts = nowIso();
    const comment: CommentItem = {
      id: `cmt-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      boardId: b.id,
      targetId: payload.targetId,
      parentId: payload.parentId ?? null,
      revision: payload.revision || b.currentRevision,
      body: payload.body.trim(),
      actorId: 'demo-owner',
      actorLabel: '技术负责人',
      status: 'open',
      resolvedBy: null,
      resolvedAt: null,
      attachmentIds: payload.attachmentIds ? [...payload.attachmentIds] : [],
      createdAt: ts,
    };
    b.comments.push(comment);
    b.lastEventId += 1;
    b.updatedAt = ts;
    return clone(comment);
  }

  uploadAttachment(id: string, file: File, targetId?: string): BoardAttachment {
    const b = this.find(id);
    const ts = nowIso();
    const attId = `att-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
    const url = `/api/boards/${encodeURIComponent(b.id)}/attachments/${attId}`;
    const attachment: BoardAttachment = {
      id: attId,
      boardId: b.id,
      targetId: targetId || '_board',
      filename: file.name || 'attachment.bin',
      contentType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
      sha256: `demo-${attId}`,
      actorId: 'demo-owner',
      actorLabel: '技术负责人',
      createdAt: ts,
      url,
    };
    this.filePayloads.set(url, file);
    b.attachments.unshift(attachment);
    b.lastEventId += 1;
    b.updatedAt = ts;
    return clone(attachment);
  }

  async resolveAttachmentBlobUrl(url: string): Promise<string> {
    const stored = this.filePayloads.get(url);
    if (stored) {
      return URL.createObjectURL(stored);
    }
    if (url.endsWith('/att-demo-shot')) {
      if (!this.cachedDemoPngDataUrl) {
        this.cachedDemoPngDataUrl = createDemoArchitecturePngDataUrl();
      }
      return this.cachedDemoPngDataUrl;
    }
    if (url.endsWith('/att-demo-csv')) {
      const csvBlob = new Blob([DEMO_CSV_CONTENT], { type: 'text/csv;charset=utf-8' });
      return URL.createObjectURL(csvBlob);
    }
    throw new Error('Demo 附件不存在');
  }

  resolveComment(id: string, payload: { commentId: string; status: 'resolved' | 'open' }): CommentItem {
    const b = this.find(id);
    const target = b.comments.find((c) => c.id === payload.commentId);
    if (!target) throw new Error('Comment not found');
    const ts = nowIso();
    target.status = payload.status;
    target.resolvedBy = payload.status === 'resolved' ? '技术负责人' : null;
    target.resolvedAt = payload.status === 'resolved' ? ts : null;
    b.lastEventId += 1;
    b.updatedAt = ts;
    return clone(target);
  }

  listShares(id: string): ShareItem[] {
    const b = this.find(id);
    return clone(b.shares);
  }

  createShare(
    id: string,
    payload: { recipient: string; role: 'viewer' | 'reviewer' | 'editor' },
  ): CreatedShare {
    const b = this.find(id);
    const token = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
    const shareId = `share-${Date.now()}`;
    const url = `${window.location.origin}/review#${token}`;
    const mcpUrl = `${window.location.origin}/mcp`;
    b.shares.unshift({
      id: shareId,
      boardId: b.id,
      recipient: payload.recipient.trim(),
      role: payload.role,
      createdAt: nowIso(),
      url,
      mcpUrl,
    });
    return {
      id: shareId,
      boardId: b.id,
      recipient: payload.recipient.trim(),
      role: payload.role,
      url,
      mcpUrl,
      mcpToken: token,
    };
  }

  revokeShare(id: string, shareId: string): { ok: true } {
    const b = this.find(id);
    b.shares = b.shares.filter((s) => s.id !== shareId);
    return { ok: true };
  }
}

export const demoStore = new DemoStore();
