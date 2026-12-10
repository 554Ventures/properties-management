// Stdio MCP entrypoint (ARCHITECTURE §7) — `npm run mcp -w apps/api`.
// Local single-user: the seeded demo account, with write tools behind
// HEARTH_MCP_ENABLE_WRITE=true. The remote connector (routes/mcp.ts) resolves
// a real user per request instead.
//
// Deliberately a separate file from ./index.ts, which routes/mcp.ts imports
// into the API server bundle: this file is the only place allowed to have
// start-a-server side effects, and nothing in the API imports it.
import { ALL_MEMBER_PERMISSIONS } from '@hearth/shared';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { deniedTools } from '../ai/tools';
import { getDemoAccountId, getDemoHomeAccountId, homeAccountIdOrRefuse } from '../plugins/auth';
import { createMcpServer } from './index';

const accountId = await getDemoAccountId();
const allowWrites = process.env.HEARTH_MCP_ENABLE_WRITE === 'true';
const server = createMcpServer({
  accountId,
  allowWrites,
  // `mode: 'home'` reaches the demo account's Home space as its owner.
  resolveSpace: async (mode) => ({
    accountId:
      mode === 'home' ? await homeAccountIdOrRefuse(await getDemoHomeAccountId()) : accountId,
    deniedTools: deniedTools('owner', [...ALL_MEMBER_PERMISSIONS], mode),
  }),
});
await server.connect(new StdioServerTransport());
// stdout is the JSON-RPC channel — human output goes to stderr only.
console.error(
  `hearth MCP server ready on stdio (write tools ${allowWrites ? 'ENABLED' : 'disabled'})`,
);
