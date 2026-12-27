import { boardQueries } from './domain/queries.js';
import { boardRecords } from './domain/records.js';
import { revisions } from './domain/revisions.js';
import { agentContext } from './domain/agent-context.js';
import { attachments } from './domain/attachments.js';
import { comments } from './domain/comments.js';
import { collaboration } from './domain/collaboration.js';

export function createBoardService({ db, member, listMembers, files, viaMcp }) {
  const actor = { ...member, viaMcp };
  const { record, current } = boardRecords({ db });
  const queries = boardQueries({ db, listMembers });
  const { get } = queries;
  const versions = revisions({ db, actor, record, get, listMembers });
  const threads = comments({ db, actor, record, current });
  const human = collaboration({ db, actor, current, get });
  const common = {
    whoami: () => member,
    listMembers,
    list: queries.list,
    get,
    recordReceipt: human.recordReceipt,
    recordVerification: human.recordVerification,
    ...agentContext({ db, actor, record }),
  };
  if (viaMcp) return { ...common, saveDraft: versions.saveDraft, comment: threads.comment };
  return {
    ...common,
    ping: queries.ping,
    create: versions.create,
    updateDraft: versions.updateDraft,
    publish: versions.publish,
    rollback: versions.rollback,
    addComment: threads.addComment,
    resolveComment: threads.resolveComment,
    markUnderstanding: human.markUnderstanding,
    ...attachments({ db, actor, record, files }),
  };
}
