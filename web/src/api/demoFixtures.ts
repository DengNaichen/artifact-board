import { DEMO_CSV } from './demoAssets.ts';
import { TECH, DELIV, ACC, Q2_DOC_V2, Q2_DOC_V1, BILLING_DOC_V1 } from './demoDocuments.ts';
import type { ActionState, BoardDocument, Receipt, VerificationState } from '../../../src/shared/board.ts';
import type { BoardAttachment, CommentItem } from '../types/board.ts';
export interface DemoBoardRecord {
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
  actionStates: Record<string, ActionState>;
  verifications: Record<string, VerificationState>;
  receipts: Record<string, Omit<Receipt, 'stale'>[]>;
  comments: CommentItem[];
  attachments: BoardAttachment[];
  createdAt: string;
  updatedAt: string;
}

export const cmt = (
  id: string,
  boardId: string,
  targetId: string,
  revision: number,
  actorId: string,
  actorLabel: string,
  body: string,
  createdAt: string,
  extra: Partial<CommentItem> = {},
): CommentItem => ({
  id,
  boardId,
  targetId,
  parentId: null,
  revision,
  body,
  actorId,
  actorLabel,
  status: 'open',
  resolvedBy: null,
  resolvedAt: null,
  attachmentIds: [],
  createdAt,
  ...extra,
});

export function createBoards(): DemoBoardRecord[] {
  return [
    {
      id: 'board-q2-core',
      project: 'default',
      currentRevision: 2,
      draftVersion: 3,
      hasUnpublishedChanges: false,
      lastEventId: 12,
      draftDoc: structuredClone(Q2_DOC_V2),
      snapshots: { 1: structuredClone(Q2_DOC_V1), 2: structuredClone(Q2_DOC_V2) },
      revisions: [
        {
          revision: 2,
          revisionId: 'rev-q2-2',
          changelog: '补充生产交付 manifest 目录说明与灰度窗口提案',
          actorLabel: TECH,
          createdAt: '2026-12-22T15:30:00Z',
        },
        {
          revision: 1,
          revisionId: 'rev-q2-1',
          changelog: '初始化 Q2 核心平台交付与排期基线',
          actorLabel: TECH,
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
          actorLabel: TECH,
          updatedAt: '2026-12-22T14:10:00Z',
        },
        ver_latency: {
          observed: '142 ms @ 2k RPS',
          status: 'passed',
          evidenceRef: 'canary-arch-snapshot.png',
          actorLabel: DELIV,
          updatedAt: '2026-12-22T16:40:00Z',
        },
        ver_rollback: {
          observed: '',
          status: 'untested',
          evidenceRef: '',
          actorLabel: ACC,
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
            createdAt: '2026-12-22T16:00:00Z',
          },
        ],
        cl_window: [
          {
            id: 'rcpt-2',
            actorId: 'actor-acceptance',
            actorLabel: ACC,
            action: 'approved',
            note: '初版排期已确认，待核对过夜灰度提案。',
            revision: 1,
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
          actorLabel: DELIV,
          createdAt: '2026-12-22T15:10:00Z',
          url: '/api/boards/board-q2-core/attachments/att-demo-shot',
        },
        {
          id: 'att-demo-csv',
          boardId: 'board-q2-core',
          targetId: 'verify_sync',
          filename: 'reconcile-run-20261222.csv',
          contentType: 'text/csv',
          sizeBytes: DEMO_CSV.length,
          sha256: '81f3c2d9a01e6b21a5e10927c4427a1d882f9d4c2a1b3e5f7c9d0e1a2b3c4d5e',
          actorId: 'actor-tech',
          actorLabel: TECH,
          createdAt: '2026-12-22T14:08:00Z',
          url: '/api/boards/board-q2-core/attachments/att-demo-csv',
        },
      ],
      comments: [
        cmt(
          'cmt-1',
          'board-q2-core',
          'schedule',
          2,
          'actor-acceptance',
          ACC,
          '接口实现进度稳定，已附灰度架构压测截图与核心表对账明细，建议 W5 前复核。',
          '2026-12-22T14:20:00Z',
          { attachmentIds: ['att-demo-shot', 'att-demo-csv'] },
        ),
        cmt(
          'cmt-2',
          'board-q2-core',
          'schedule',
          2,
          'actor-delivery',
          DELIV,
          '周五晚完成回滚演练后，我会直接更新集成验证排期。',
          '2026-12-22T16:05:00Z',
          { parentId: 'cmt-1' },
        ),
        cmt(
          'cmt-3',
          'board-q2-core',
          'cl_window',
          2,
          'actor-tech',
          TECH,
          '赞同先保持 10% 灰度过夜，值班表我今晚补全。',
          '2026-12-22T17:02:00Z',
        ),
        cmt(
          'cmt-4',
          'board-q2-core',
          'delivery_v2',
          2,
          'actor-delivery',
          DELIV,
          'rollback-v2.sh 已在预发验证通过，digest 与包内一致，附预发架构延迟截图。',
          '2026-12-22T15:18:00Z',
          {
            status: 'resolved',
            resolvedBy: TECH,
            resolvedAt: '2026-12-22T18:10:00Z',
            attachmentIds: ['att-demo-shot'],
          },
        ),
        cmt(
          'cmt-5',
          'board-q2-core',
          'verify_sync',
          2,
          'actor-acceptance',
          ACC,
          '前两项已附实测 CSV 明细与截图，回滚演练项预计周四晚补录。',
          '2026-12-22T16:30:00Z',
          { attachmentIds: ['att-demo-shot', 'att-demo-csv'] },
        ),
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
      draftDoc: structuredClone(BILLING_DOC_V1),
      snapshots: { 1: structuredClone(BILLING_DOC_V1) },
      revisions: [
        {
          revision: 1,
          revisionId: 'rev-bil-1',
          changelog: '首次发布计费引擎迁移评审基线',
          actorLabel: DELIV,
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
          actorLabel: ACC,
          updatedAt: '2026-12-22T13:15:00Z',
        },
        ver_bil_latency: {
          observed: '+6 ms',
          status: 'passed',
          evidenceRef: 'latency-trace-1222',
          actorLabel: DELIV,
          updatedAt: '2026-12-22T13:20:00Z',
        },
      },
      receipts: {},
      attachments: [],
      comments: [
        cmt(
          'cmt-bil-1',
          'board-billing',
          'bil_verify',
          1,
          'actor-acceptance',
          ACC,
          '剩余 2 条边界记录来自跨时区优惠券抵扣，已在 rc2 修复待重跑。',
          '2026-12-22T13:15:00Z',
        ),
      ],
      createdAt: '2026-12-21T09:30:00Z',
      updatedAt: '2026-12-22T13:20:00Z',
    },
  ];
}
