// MCP `mode` argument (docs/PLAN-MYHOME.md §3): one connector reaches both the
// Rental books and the Home space, side picked per tool call.
import { describe, it, expect, afterEach } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ALL_MEMBER_PERMISSIONS } from '@hearth/shared';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createMcpServer, type McpSpaceResolver } from '../mcp/index';
import { deniedTools } from '../ai/tools';
import { getDemoAccountId, getDemoHomeAccountId } from '../plugins/auth';
import { HttpError } from '../lib/errors';
import { DEMO_HOME_ADDRESS, DEMO_HOME_VALUATION_CENTS } from '../../prisma/seed-constants';

type ResolveSpace = McpSpaceResolver;

const defaultResolveSpace: ResolveSpace = async (mode) => ({
  accountId: mode === 'home' ? await getDemoHomeAccountId() : await getDemoAccountId(),
  deniedTools: deniedTools('owner', [...ALL_MEMBER_PERMISSIONS], mode),
});

let client: Client | null = null;
let server: McpServer | null = null;

/** `resolveSpace: null` builds a server with no resolver at all. */
async function connect(opts: { resolveSpace?: ResolveSpace | null } = {}): Promise<Client> {
  const resolveSpace =
    opts.resolveSpace === null ? undefined : (opts.resolveSpace ?? defaultResolveSpace);
  server = createMcpServer({ accountId: await getDemoAccountId(), allowWrites: false, resolveSpace });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'mcp-mode-test-client', version: '1.0.0' });
  await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);
  return client;
}

async function disconnect() {
  if (client) {
    await client.close();
    client = null;
  }
  if (server) {
    await server.close();
    server = null;
  }
}

afterEach(disconnect);

function textOf(result: any): string {
  const content = result?.content;
  if (!Array.isArray(content)) return '';
  return content
    .map((part: any) => (typeof part?.text === 'string' ? part.text : ''))
    .join('');
}

async function callToolJson(name: string, args: Record<string, unknown> = {}): Promise<any> {
  const result = await client!.callTool({ name, arguments: args });
  expect(result.isError).toBeFalsy();
  return JSON.parse(textOf(result)) as any;
}

async function callToolError(name: string, args: Record<string, unknown> = {}): Promise<string> {
  const result = await client!.callTool({ name, arguments: args });
  expect(result.isError).toBe(true);
  return textOf(result);
}

describe('mcp mode argument', () => {
  it('advertises the mode argument on space-scoped tools', async () => {
    await connect();

    const { tools } = await client!.listTools();
    const names = tools.map((tool) => tool.name);
    expect(names).toContain('get_home_summary');
    expect(names).toContain('list_properties');

    const listProperties = tools.find((tool) => tool.name === 'list_properties') as any;
    const schema = listProperties?.inputSchema;
    expect(schema?.properties?.mode).toBeDefined();
    expect(schema?.properties?.mode?.enum).toEqual(['rental', 'home']);
  });

  describe('get_home_summary', () => {
    it('defaults to the home side and reports the demo home valuation', async () => {
      await connect();

      const summary = await callToolJson('get_home_summary');

      expect(summary.valueCents).toBe(DEMO_HOME_VALUATION_CENTS);
      expect(summary.valueSource).toBe('valuation');
      expect(summary.equityCents).toBe(summary.valueCents - summary.mortgageBalanceCents);
    });

    it('rejects an explicit rental mode', async () => {
      await connect();

      const message = await callToolError('get_home_summary', { mode: 'rental' });

      expect(message).toContain("mode: 'home'");
    });
  });

  describe('list_properties', () => {
    it('lists the rental side by default', async () => {
      await connect();

      const properties = await callToolJson('list_properties');

      expect(Array.isArray(properties)).toBe(true);
      expect(properties.length).toBeGreaterThan(0);

      const addresses = properties.map((property: any) => property.addressLine1);
      expect(addresses).not.toContain(DEMO_HOME_ADDRESS.addressLine1);
    });

    it('lists the home side when mode is home', async () => {
      await connect();

      const properties = await callToolJson('list_properties', { mode: 'home' });

      expect(Array.isArray(properties)).toBe(true);
      expect(properties).toHaveLength(1);
      expect(properties[0].addressLine1).toBe(DEMO_HOME_ADDRESS.addressLine1);
    });
  });

  describe('get_rent_status', () => {
    it('rejects an explicit home mode', async () => {
      await connect();

      const message = await callToolError('get_rent_status', { mode: 'home' });

      expect(message).toContain('Rental-side only');
    });
  });

  describe('resolveSpace failures', () => {
    it('surfaces the resolver error message for the denied side', async () => {
      const resolveSpace: ResolveSpace = async (mode) => {
        if (mode === 'home') {
          throw new HttpError(403, 'forbidden', "You don't have access to this account's Home space.");
        }
        return {
          accountId: await getDemoAccountId(),
          deniedTools: deniedTools('owner', [...ALL_MEMBER_PERMISSIONS], mode),
        };
      };

      await connect({ resolveSpace });

      const message = await callToolError('list_properties', { mode: 'home' });
      expect(message).toContain("You don't have access to this account's Home space.");

      const properties = await callToolJson('list_properties');
      expect(Array.isArray(properties)).toBe(true);
    });
  });

  describe('servers without a resolver', () => {
    it('errors on the home side and still serves the rental side', async () => {
      await connect({ resolveSpace: null });

      const message = await callToolError('list_properties', { mode: 'home' });
      expect(message).toContain("isn't available");

      const properties = await callToolJson('list_properties');
      expect(Array.isArray(properties)).toBe(true);
    });
  });
});
