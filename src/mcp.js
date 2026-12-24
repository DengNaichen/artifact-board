import { McpServer } from '@modelcontextprotocol/server';
import { createMcpHandler } from 'agents/mcp/server';
import { z } from 'zod';
import { parseInput } from './domain.js';
import {
  supportedCatalog, listSchema, getSchema, saveDraftSchema, receiptSchema, verificationSchema, commentToolSchema,
  agentContextListSchema, agentContextSaveSchema, agentContextDeleteSchema
} from './schema.js';

const tools = [
  ['whoami', 'Current authenticated member. All actions automatically use this identity.', z.strictObject({}), 'whoami', true],
  ['list_members', 'Workspace members. Use their IDs in recipientIds, ownerId and requiredApproverIds.', z.strictObject({}), 'listMembers', true],
  ['list_boards', 'List accessible boards, optionally filtered by project.', listSchema, 'list', true],
  ['get_board', 'Read a published, historical or draft board with its collaboration projections and agent context index.', getSchema, 'get', true],
  ['save_draft', 'Create a draft board or replace or patch an existing draft using its expected draft version. Publishing a revision happens in the web UI.', saveDraftSchema, 'saveDraft'],
  ['record_receipt', 'Submit your own receipt on the current published revision. Use requiredApproverIds, or legacySignerIds for name-only clauses, to check your whoami ID. Never sign for another person.', receiptSchema, 'recordReceipt'],
  ['record_verification', 'Record observed verification results on the current published revision.', verificationSchema, 'recordVerification'],
  ['comment', 'Add a cross-version comment or resolve or reopen a root thread.', commentToolSchema, 'comment'],
  ['get_agent_context', 'Read agent-channel context records on a board, optionally filtered by targetId and key. Returns full entries including body.', agentContextListSchema, 'getAgentContext', true],
  ['save_agent_context', 'Create or update a named agent-channel context record anchored to _board, a card, or a sub-item. Works on drafts and published boards without affecting human sign-offs or understanding marks.', agentContextSaveSchema, 'saveAgentContext'],
  ['delete_agent_context', 'Delete a named agent-channel context record from a board.', agentContextDeleteSchema, 'deleteAgentContext']
];

export function createBoardMcp(service) {
  function createServer() {
    const server = new McpServer({ name: 'artifact-board', version: '0.2.0' });
    server.registerResource('catalog', 'artifact://catalog', {
      title: 'Artifact Board Catalog', mimeType: 'application/json',
      description: 'A2UI v1.0 Custom Catalog and Board document schema.'
    }, async uri => ({ contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(supportedCatalog) }] }));

    for (const [name, description, schema, method, readOnly = false] of tools) {
      server.registerTool(name, {
        description, inputSchema: schema, annotations: { readOnlyHint: readOnly },
        outputSchema: z.object({ result: z.unknown() })
      }, async input => {
        try {
          const value = await service[method](parseInput(schema, input));
          return { content: [{ type: 'text', text: JSON.stringify(value) }], structuredContent: { result: value } };
        } catch (error) {
          if (!error.status) console.error(error);
          const failure = { error: error.status ? error.message : 'Unable to complete the request.', status: error.status ?? 500, ...(error.details ? { details: error.details } : {}) };
          return { isError: true, content: [{ type: 'text', text: JSON.stringify(failure) }] };
        }
      });
    }
    return server;
  }
  return createMcpHandler(createServer, { route: '/mcp' });
}
