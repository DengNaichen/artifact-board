import { McpServer } from '@modelcontextprotocol/server';
import { createMcpHandler } from 'agents/mcp/server';
import { z } from 'zod';
import { hasPermission, parseInput } from './domain.js';
import {
  supportedCatalog, listSchema, getSchema, saveDraftSchema, publishSchema, receiptSchema, verificationSchema, commentToolSchema
} from './schema.js';

const tools = [
  ['read', 'list_boards', 'List accessible boards, optionally filtered by project.', listSchema, 'list', true],
  ['read', 'get_board', 'Read a published, historical or authorized draft board with its collaboration projections.', getSchema, 'get', true],
  ['draft', 'save_draft', 'Create a board (owner only) or replace or patch an existing draft using its expected draft version.', saveDraftSchema, 'saveDraft'],
  ['manage', 'publish', 'Publish the draft as the next immutable revision, optionally checking both version counters.', publishSchema, 'publish'],
  ['collaborate', 'record_receipt', 'Record an attributed receipt on the current published revision, optionally updating an action item status.', receiptSchema, 'recordReceipt'],
  ['collaborate', 'record_verification', 'Record observed verification results on the current published revision.', verificationSchema, 'recordVerification'],
  ['collaborate', 'comment', 'Add a cross-version comment or resolve or reopen a root thread.', commentToolSchema, 'comment']
];

export function createBoardMcp(service) {
  function createServer() {
    const server = new McpServer({ name: 'artifact-board', version: '0.2.0' });
    server.registerResource('catalog', 'artifact://catalog', {
      title: 'Artifact Board Catalog', mimeType: 'application/json',
      description: 'A2UI v1.0 Custom Catalog and Board document schema.'
    }, async uri => ({ contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(supportedCatalog) }] }));

    for (const [permission, name, description, schema, method, readOnly = false] of tools) {
      if (!hasPermission(service.actor, permission)) continue;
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
