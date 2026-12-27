import type { BoardClient } from './httpClient.ts';
import { canSignClause, projectReceipts } from '../../../src/shared/agreements.ts';
import type { BoardDocument, Receipt } from '../../../src/shared/board.ts';
import type {
  BoardAttachment,
  BoardDetail,
  BoardRef,
  BoardSummary,
  CardUnderstandingState,
  CommentItem,
  PingResponse,
  SessionInfo,
} from '../types/board.ts';

import { computePulse, countOpenThreads } from '../../../src/shared/pulse.ts';
import { unchangedActionIds } from '../../../src/shared/revisions.ts';
import { getCardTargetIds, understandingContent } from '../../../src/shared/cards.ts';
import { TECH, DELIV, ACC } from './demoDocuments.ts';
import { DEMO_CSV, createDemoArchitecturePng } from './demoAssets.ts';
import { createBoards, cmt, type DemoBoardRecord } from './demoFixtures.ts';
const nowIso = () => new Date().toISOString();

type Results = Pick<DemoBoardRecord, 'actionStates' | 'verifications'>;
function currentDocument(board: DemoBoardRecord, revision: number) {
  if (revision !== board.currentRevision) throw new Error('看板版本已变化，请刷新后重试');
  return board.snapshots[revision];
}

function projectBoard(board: DemoBoardRecord, doc: BoardDocument, revision: number, results?: Results) {
  const targets = new Set(['_board', ...doc.cards.flatMap(getCardTargetIds)]);
  const history = Object.entries(board.receipts).flatMap(([id, rows]) =>
    rows.map((row): [string, typeof row] => [id, row]),
  );
  const receipts = projectReceipts(targets, revision, history);
  const commentCounts = countOpenThreads(board.comments);
  const { actionStates, verifications } = results ?? { actionStates: {}, verifications: {} };
  return {
    actionStates: structuredClone(actionStates),
    verifications: structuredClone(verifications),
    receipts,
    commentCounts,
    pulse: computePulse(doc, actionStates, verifications, receipts, commentCounts),
  };
}

export class DemoStore {
  private boards = createBoards();
  private pastResults = new Map<string, Results>();
  private filePayloads = new Map<string, Blob>();
  private understood = new Map<string, CardUnderstandingState>();
  private cachedDemoPng: string | null = null;

  private find(id: string): DemoBoardRecord {
    const b = this.boards.find((x) => x.id === id);
    if (!b) throw new Error(`Board not found: ${id}`);
    return b;
  }
  private bump(b: DemoBoardRecord): string {
    b.lastEventId += 1;
    return (b.updatedAt = nowIso());
  }

  getSession(): SessionInfo {
    return { actor: { id: 'actor-tech', label: TECH, email: 'tech@demo.invalid' } };
  }
  listBoards(project?: string): BoardSummary[] {
    return this.boards
      .filter((b) => project === undefined || b.project === project)
      .map((b) => {
        const doc = b.snapshots[b.currentRevision];
        return {
          id: b.id,
          project: b.project,
          title: doc.title,
          summary: doc.summary,
          owner: doc.owner,
          dueDate: doc.dueDate,
          currentRevision: b.currentRevision,
          hasDraft: true,
          hasUnpublishedChanges: b.hasUnpublishedChanges,
          draftVersion: b.draftVersion,
          cardCount: doc.cards.length,
          pulse: projectBoard(b, doc, b.currentRevision, b).pulse,
          updatedAt: b.updatedAt,
        };
      });
  }
  markUnderstanding(board: BoardDetail, cardId: string, key: string, understood: boolean): CardUnderstandingState {
    const id = board.id;
    const latest = this.getBoard(id, board.ref === 'draft' ? 'draft' : 'published');
    if (
      latest.revision !== board.revision ||
      latest.understandings?.[cardId]?.key !== key ||
      (board.ref === 'draft' && latest.draftMeta?.draftVersion !== board.draftMeta?.draftVersion)
    )
      throw new Error('卡片已更新，请重新阅读后再标记。');
    const { id: actorId, label } = this.getSession().actor;
    const state = { key, people: understood ? [{ actorId, label, createdAt: nowIso() }] : [] };
    this.understood.set(JSON.stringify([id, cardId, key]), state);
    return state;
  }
  getBoard(id: string, ref: BoardRef = 'published'): BoardDetail {
    const b = this.find(id),
      isDraft = ref === 'draft',
      rev = typeof ref === 'number' ? ref : b.currentRevision;
    const doc = isDraft ? b.draftDoc : b.snapshots[rev];
    if (!doc) throw new Error('版本不存在');
    const results = isDraft ? undefined : rev === b.currentRevision ? b : this.pastResults.get(id + ':' + rev);
    const projection = projectBoard(b, doc, isDraft ? 0 : rev, results);
    const understandings: Record<string, CardUnderstandingState> = {};
    for (const card of doc.cards) {
      const key = understandingContent(card, projection.verifications, b.attachments);
      if (key)
        understandings[card.id] = this.understood.get(JSON.stringify([id, card.id, key])) ?? { key, people: [] };
    }
    return {
      id: b.id,
      project: b.project,
      ref,
      revision: rev,
      currentRevision: b.currentRevision,
      revisionId: isDraft ? null : (b.revisions.find((r) => r.revision === rev)?.revisionId ?? null),
      document: structuredClone(doc),
      understandings,
      ...projection,
      comments: structuredClone(b.comments),
      attachments: structuredClone(b.attachments),
      revisions: structuredClone(b.revisions),
      history: [],
      draftMeta: {
        baseRevision: b.currentRevision,
        draftVersion: b.draftVersion,
        hasUnpublishedChanges: b.hasUnpublishedChanges,
        actorLabel: TECH,
        updatedAt: b.updatedAt,
      },
      createdBy: { id: 'actor-delivery', label: DELIV },
      recipients: [
        { id: 'actor-tech', label: TECH },
        { id: 'actor-acceptance', label: ACC },
      ],
      canInteract: !isDraft && rev === b.currentRevision,
      createdAt: b.createdAt,
      updatedAt: b.updatedAt,
    };
  }
  ping(id: string): PingResponse {
    const { currentRevision, draftVersion, hasUnpublishedChanges, lastEventId, updatedAt } = this.find(id);
    return { currentRevision, draftVersion, hasUnpublishedChanges, lastEventId, updatedAt };
  }
  publish(
    id: string,
    { expectedDraftVersion, expectedRevision, changelog }: Parameters<BoardClient['publish']>[1],
  ): BoardDetail {
    const b = this.find(id);
    if (
      (expectedDraftVersion !== undefined && expectedDraftVersion !== b.draftVersion) ||
      (expectedRevision !== undefined && expectedRevision !== b.currentRevision)
    )
      throw new Error('看板版本已变化，请刷新后重试');
    const nextRev = b.currentRevision + 1,
      ts = this.bump(b);
    this.pastResults.set(id + ':' + b.currentRevision, {
      actionStates: b.actionStates,
      verifications: b.verifications,
    });
    const unchanged = new Set(unchangedActionIds(b.snapshots[b.currentRevision], b.draftDoc));
    b.actionStates = Object.fromEntries(Object.entries(b.actionStates).filter(([id]) => unchanged.has(id)));
    b.verifications = {};
    b.currentRevision = nextRev;
    b.hasUnpublishedChanges = false;
    b.snapshots[nextRev] = structuredClone(b.draftDoc);
    b.revisions.unshift({
      revision: nextRev,
      revisionId: `rev-${b.id}-${nextRev}`,
      changelog: changelog?.trim() || `发布版本 v${nextRev}`,
      actorLabel: TECH,
      createdAt: ts,
    });
    return this.getBoard(id, 'published');
  }
  rollback(id: string, { targetRevision, mode, changelog }: Parameters<BoardClient['rollback']>[1]): BoardDetail {
    const b = this.find(id),
      snap = b.snapshots[targetRevision];
    if (!snap) throw new Error(`Revision v${targetRevision} not found`);
    b.draftDoc = structuredClone(snap);
    b.draftVersion += 1;
    b.hasUnpublishedChanges = JSON.stringify(snap) !== JSON.stringify(b.snapshots[b.currentRevision]);
    this.bump(b);
    if (mode === 'publish') return this.publish(id, { changelog });
    return this.getBoard(id, 'draft');
  }
  recordReceipt(id: string, p: Parameters<BoardClient['recordReceipt']>[1]): BoardDetail {
    const b = this.find(id);
    const doc = currentDocument(b, p.revision);
    if (p.targetId !== '_board' && !doc.cards.flatMap(getCardTargetIds).includes(p.targetId))
      throw new Error('回执目标不存在');
    if (p.actionStatus && !doc.cards.some((c) => c.type === 'action' && c.items.some((i) => i.id === p.targetId)))
      throw new Error('行动项不存在');
    const clause = doc.cards
      .flatMap((c) => (c.type === 'agreement' ? (c.clauses ?? []) : []))
      .find((x) => x.id === p.targetId);
    if (clause && !canSignClause(clause, this.getSession().actor.id)) throw new Error('只能提交本人的指定回执');
    const ts = this.bump(b);
    if (p.actionStatus) b.actionStates[p.targetId] = { status: p.actionStatus, note: p.note, updatedAt: ts };
    const receipt: Omit<Receipt, 'stale'> = {
      id: crypto.randomUUID(),
      actorId: 'actor-tech',
      actorLabel: TECH,
      action: p.action,
      note: p.note?.trim() || undefined,
      actionStatus: p.actionStatus,
      revision: p.revision,
      createdAt: ts,
    };
    b.receipts[p.targetId] = [...(b.receipts[p.targetId] ?? []), receipt];
    return this.getBoard(id);
  }
  recordVerification(id: string, p: Parameters<BoardClient['recordVerification']>[1]): BoardDetail {
    const b = this.find(id);
    const entry = currentDocument(b, p.revision)
      .cards.flatMap((c) => (c.type === 'verification' ? c.entries : []))
      .find((e) => e.id === p.entryId);
    if (!entry) throw new Error('核验项不存在');
    const previous = b.verifications[p.entryId] ?? entry;
    const ts = this.bump(b);
    b.verifications[p.entryId] = {
      status: p.status,
      observed: p.observed ?? previous.observed ?? '',
      evidenceRef: p.evidenceRef ?? previous.evidenceRef ?? '',
      actorLabel: TECH,
      updatedAt: ts,
    };
    return this.getBoard(id);
  }
  addComment(id: string, p: Parameters<BoardClient['addComment']>[1]): CommentItem {
    const b = this.find(id);
    const doc = currentDocument(b, p.revision);
    if (
      p.parentId
        ? !b.comments.some((c) => c.id === p.parentId && c.targetId === p.targetId)
        : p.targetId !== '_board' && !doc.cards.flatMap(getCardTargetIds).includes(p.targetId)
    )
      throw new Error('批注目标不存在');
    if (p.attachmentIds?.some((id) => !b.attachments.some((a) => a.id === id))) throw new Error('附件不存在');
    const ts = this.bump(b);
    const item = cmt(crypto.randomUUID(), b.id, p.targetId, p.revision, 'actor-tech', TECH, p.body.trim(), ts, {
      parentId: p.parentId ?? null,
      attachmentIds: p.attachmentIds ? [...p.attachmentIds] : [],
    });
    b.comments.push(item);
    return structuredClone(item);
  }
  uploadAttachment(id: string, file: File, targetId?: string): BoardAttachment {
    const b = this.find(id),
      ts = this.bump(b),
      attId = crypto.randomUUID(),
      url = `/api/boards/${encodeURIComponent(b.id)}/attachments/${attId}`;
    const att: BoardAttachment = {
      id: attId,
      boardId: b.id,
      targetId: targetId || '_board',
      filename: file.name || 'attachment.bin',
      contentType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
      sha256: `demo-${attId}`,
      actorId: 'actor-tech',
      actorLabel: TECH,
      createdAt: ts,
      url,
    };
    this.filePayloads.set(url, file);
    b.attachments.unshift(att);
    return structuredClone(att);
  }
  async resolveAttachmentBlobUrl(url: string): Promise<string> {
    const stored = this.filePayloads.get(url);
    if (stored) return URL.createObjectURL(stored);
    if (url.endsWith('/att-demo-shot')) return (this.cachedDemoPng ??= createDemoArchitecturePng());
    if (url.endsWith('/att-demo-csv'))
      return URL.createObjectURL(new Blob([DEMO_CSV], { type: 'text/csv;charset=utf-8' }));
    throw new Error('Demo 附件不存在');
  }
  resolveComment(id: string, p: Parameters<BoardClient['resolveComment']>[1]): CommentItem {
    const b = this.find(id),
      target = b.comments.find((c) => c.id === p.commentId);
    if (!target || target.parentId) throw new Error('Comment not found');
    const ts = this.bump(b);
    target.status = p.status;
    target.resolvedBy = p.status === 'resolved' ? TECH : null;
    target.resolvedAt = p.status === 'resolved' ? ts : null;
    return structuredClone(target);
  }
}
