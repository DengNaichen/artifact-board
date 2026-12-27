import type { BoardClient } from './httpClient.ts';
import { DemoStore } from './demoStore.ts';
export function createDemoClient(): BoardClient {
  const store = new DemoStore();
  return {
    getAuthStatus: async () => ({ googleEnabled: false }),
    logout: async () => {},
    getSession: async () => store.getSession(),
    listBoards: async (project) => store.listBoards(project),
    getBoard: async (id, ref) => store.getBoard(id, ref),
    ping: async (id) => store.ping(id),
    markUnderstanding: async (board, cardId, key, understood) =>
      store.markUnderstanding(board, cardId, key, understood),
    publish: async (id, p) => store.publish(id, p),
    rollback: async (id, p) => store.rollback(id, p),
    recordReceipt: async (id, p) => store.recordReceipt(id, p),
    recordVerification: async (id, p) => store.recordVerification(id, p),
    addComment: async (id, p) => store.addComment(id, p),
    resolveComment: async (id, p) => store.resolveComment(id, p),
    uploadAttachment: async (id, file, target) => store.uploadAttachment(id, file, target),
    fetchAttachmentBlobUrl: async (url) => store.resolveAttachmentBlobUrl(url),
    listMembers: async () => [
      store.getSession().actor,
      { id: 'actor-delivery', label: '交付负责人', email: 'delivery@demo.invalid' },
      { id: 'actor-acceptance', label: '验收负责人', email: 'acceptance@demo.invalid' },
      { id: 'actor-reviewer', label: '甲方评审', email: 'reviewer@demo.invalid' },
    ],
  };
}
