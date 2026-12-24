import { z } from 'zod';

const reserved = new Set([...Object.getOwnPropertyNames(Object.prototype), 'prototype', 'root']);
export const identifier = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/).refine(id => !reserved.has(id), 'Reserved identifier');
const boardId = z.string().uuid();
const revision = z.number().int().positive();
const draftVersion = z.number().int().positive();
const text = z.string().min(1);
const optionalText = z.string().optional();
const project = z.string().min(1).max(120);
const ids = z.array(identifier);
const span = z.enum(['full', 'half', 'wide', 'narrow']);
export const actionStatus = z.enum(['todo', 'in_progress', 'blocked', 'done']);
export const verificationStatus = z.enum(['untested', 'blocked', 'passed', 'failed']);
const receiptAction = z.enum(['submitted', 'approved', 'changes_requested', 'waived', 'accepted']);
const baseCard = { id: identifier, title: text, subtitle: optionalText, span: span.optional() };
const card = (type, fields) => z.strictObject({ ...baseCard, type: z.literal(type), ...fields });
const clauseFields = { title: text, condition: text, requiredEvidence: optionalText, requiredApprovers: z.array(text).optional(), requiredApproverIds: z.array(text).optional() };
const proposal = z.union([z.string(), z.strictObject({
  title: text.optional(), condition: text.optional(), reason: optionalText, requiredEvidence: optionalText, requiredApprovers: z.array(text).optional(), requiredApproverIds: z.array(text).optional()
})]).nullable().optional();

export const cardSchemas = {
  agreement: card('agreement', {
    markdown: z.string(),
    clauses: z.array(z.strictObject({ id: identifier, ...clauseFields, proposed: proposal }))
  }),
  action: card('action', {
    defaultView: z.enum(['gantt', 'list']).optional(),
    timeScale: z.array(text).optional(), todayMarker: optionalText,
    items: z.array(z.strictObject({
      id: identifier, title: text, owner: optionalText, ownerId: text.optional(), period: optionalText,
      start: z.number().int().positive().optional(), end: z.number().int().positive().optional(),
      dueDate: optionalText, dependsOn: ids.optional(), agreementRef: identifier.optional(), defaultStatus: actionStatus.optional()
    }))
  }),
  deliverable: card('deliverable', {
    versionLabel: optionalText, diffSummary: optionalText, markdown: z.string(),
    artifacts: z.array(z.strictObject({ id: identifier, name: text, uri: optionalText, digest: optionalText, kind: optionalText, description: optionalText })).optional(),
    coversAgreements: ids.optional()
  }),
  verification: card('verification', {
    environment: optionalText, targetVersion: optionalText, method: optionalText,
    entries: z.array(z.strictObject({
      id: identifier, subject: text, agreementRef: identifier.optional(), deliverableRef: identifier.optional(),
      expected: z.string(), observed: optionalText, status: verificationStatus, evidenceRef: optionalText
    }))
  })
};
export const cardSchema = z.discriminatedUnion('type', Object.values(cardSchemas));
export const actionsOf = document => document.cards.flatMap(card => card.type === 'action' ? card.items : []);
export const clausesOf = document => document.cards.flatMap(card => card.type === 'agreement' ? card.clauses : []);
export const entriesOf = document => document.cards.flatMap(card => card.type === 'verification' ? card.entries : []);
export const subItemsOf = card => card.items ?? card.clauses ?? card.artifacts ?? card.entries ?? [];
export const targetsOf = document => new Set(['_board', ...document.cards.flatMap(card => [card.id, ...subItemsOf(card).map(item => item.id)])]);
export const defaultSpan = { action: 'full', verification: 'full', agreement: 'wide', deliverable: 'narrow' };
const metaFields = {
  title: text, summary: z.string(), project: project.optional(), owner: optionalText,
  ownerId: text.optional(), recipientIds: z.array(text).optional(), dueDate: optionalText
};
export const documentSchema = z.strictObject({
  ...metaFields, cards: z.array(cardSchema)
}).superRefine((document, ctx) => {
  const allIds = document.cards.flatMap(card => [card.id, ...subItemsOf(card).map(item => item.id)]);
  if (new Set(allIds).size !== allIds.length) ctx.addIssue({ code: 'custom', message: 'All card and sub-item IDs must be unique' });
  if (new TextEncoder().encode(JSON.stringify(document)).byteLength > 250 * 1024) ctx.addIssue({ code: 'custom', message: 'Document exceeds 250 KiB' });
});

const changelog = z.string().max(4000).default('');
const note = z.string().max(4000).default('');
export const createSchema = z.strictObject({ document: documentSchema, publishImmediately: z.boolean().default(false), changelog });
export const createDraftSchema = z.strictObject({ document: documentSchema });
export const listSchema = z.strictObject({ project: project.optional() });
export const idSchema = z.strictObject({ boardId });
export const getSchema = z.strictObject({ boardId, ref: z.union([z.enum(['published', 'draft']), revision]).optional(), includeHistory: z.boolean().optional() });
const patchOperation = z.discriminatedUnion('op', [
  z.strictObject({ ...metaFields, op: z.literal('update_meta'), title: text.optional(), summary: optionalText }),
  z.strictObject({ op: z.literal('upsert_card'), card: cardSchema, afterId: identifier.optional() }),
  z.strictObject({ op: z.literal('remove_card'), cardId: identifier })
]);
export const updateDraftSchema = z.discriminatedUnion('mode', [
  z.strictObject({ boardId, expectedDraftVersion: draftVersion, mode: z.literal('replace'), document: documentSchema }),
  z.strictObject({ boardId, expectedDraftVersion: draftVersion, mode: z.literal('patch'), operations: z.array(patchOperation).min(1) })
]);
export const saveDraftSchema = z.union([createDraftSchema, updateDraftSchema]);
export const publishSchema = z.strictObject({ boardId, expectedDraftVersion: draftVersion.optional(), expectedRevision: z.number().int().nonnegative().optional(), changelog });
export const rollbackSchema = z.strictObject({ boardId, targetRevision: revision, mode: z.enum(['to_draft', 'publish']), changelog });
const targetId = z.union([identifier, z.literal('_board')]);
export const attachmentTargetSchema = targetId.default('_board');
export const attachmentListSchema = z.strictObject({ boardId, targetId: targetId.optional() });
export const attachmentDownloadSchema = z.strictObject({ boardId, attachmentId: z.string().uuid() });
export const contextKey = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/).refine(key => !reserved.has(key), 'Reserved key');
const contextBody = z.string().min(1).refine(
  value => new TextEncoder().encode(value).byteLength <= 64 * 1024,
  'Agent context body exceeds 64 KiB'
);
export const agentContextListSchema = z.strictObject({ boardId, targetId: targetId.optional(), key: contextKey.optional() });
export const agentContextSaveSchema = z.strictObject({
  boardId, targetId: targetId.default('_board'), key: contextKey,
  summary: z.string().max(500).default(''), body: contextBody,
  revision: z.number().int().nonnegative().optional()
});
export const agentContextDeleteSchema = z.strictObject({ boardId, targetId: targetId.default('_board'), key: contextKey });
export const understandingSchema = z.strictObject({
  boardId, cardId: identifier, key: z.string().regex(/^[a-f0-9]{64}$/), understood: z.boolean(),
  revision: z.number().int().nonnegative(), draftVersion: draftVersion.optional()
});
export const receiptSchema = z.strictObject({ boardId, revision, targetId, action: receiptAction, note, actionStatus: actionStatus.optional() });
export const verificationSchema = z.strictObject({ boardId, revision, entryId: identifier, status: verificationStatus, observed: optionalText, evidenceRef: optionalText });
export const commentSchema = z.strictObject({ boardId, revision, targetId, parentId: z.string().uuid().nullable().optional(), body: text.max(8000), attachmentIds: z.array(z.string().uuid()).max(10).optional() });
export const resolveSchema = z.strictObject({ boardId, commentId: z.string().uuid(), status: z.enum(['open', 'resolved']) });
export const commentToolSchema = z.discriminatedUnion('op', [
  commentSchema.extend({ op: z.literal('add') }),
  z.strictObject({ boardId, commentId: z.string().uuid(), op: z.enum(['resolve', 'reopen']) })
]);
export const componentNames = { agreement: 'Agreement', action: 'Action', deliverable: 'Deliverable', verification: 'Verification' };
const bindingSchema = { type: 'object', properties: { '@path': { type: 'string' } }, required: ['@path'], additionalProperties: false };
const components = Object.fromEntries(Object.entries(cardSchemas).map(([type, schema]) => {
  const { properties, required } = z.toJSONSchema(schema);
  delete properties.type;
  const fields = ['openCommentCount', 'receipts', ...(type === 'action' ? ['actionStates'] : type === 'verification' ? ['verifications'] : [])];
  Object.assign(properties, { component: { const: componentNames[type] }, ...Object.fromEntries(fields.map(field => [field, bindingSchema])) });
  return [componentNames[type], { type: 'object', properties, required: ['component', ...fields, ...required.filter(key => key !== 'type')], additionalProperties: false }];
}));
components.Board = {
  type: 'object', properties: {
    id: { type: 'string' }, component: { const: 'Board' }, title: { type: 'string' },
    summary: { type: 'string' }, children: { type: 'array', items: { type: 'string' } },
    pulse: bindingSchema, openCommentCount: bindingSchema, receipts: bindingSchema
  },
  required: ['id', 'component', 'title', 'summary', 'children', 'pulse', 'openCommentCount', 'receipts'], additionalProperties: false
};

const catalogId = 'https://artifact-board.local/a2ui/v1_0/catalog.json';
export const supportedCatalog = {
  $schema: 'https://json-schema.org/draft/2020-12/schema', $id: catalogId,
  protocolVersion: '1.0', catalogId, title: 'Artifact Board Custom Catalog', components, functions: {},
  $defs: {
    anyComponent: { oneOf: Object.keys(components).map(name => ({ $ref: `#/components/${name}` })), discriminator: { propertyName: 'component' } },
    anyFunction: false
  },
  authoringGuidelines: {
    mermaid: {
      avoidWideStrips: 'Never put more than 4 sequential hops in a single horizontal flowchart LR.',
      stackedSwimlanes: 'For pipelines with 5+ steps, use outer `flowchart TB` with 2-3 `subgraph` blocks each using internal `direction LR`, connected between subgraphs (or use `direction RL` on the lower row for an S-wrap).',
      nodeLineBreaks: 'Wrap node labels longer than ~10 CJK chars (or ~18 Latin chars) into 2 lines with `<br/>` (title on line 1, details on line 2).',
      syntaxQuoting: 'Always quote node labels containing punctuation like `·`, `/`, `&`, or parentheses: `N["标题<br/>说明"]`.',
      verticalDefault: 'For simple linear flows without swimlanes, prefer `flowchart TB` so diagrams fit cleanly without horizontal scrolling.'
    }
  },
  documentSchema: z.toJSONSchema(documentSchema)
};
