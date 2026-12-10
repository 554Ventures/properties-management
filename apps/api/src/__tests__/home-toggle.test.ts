// Home tab setting (docs/PLAN-MYHOME.md): Home is opt-in via Account.homeEnabled.
// With the flag off, every Home surface — the REST routes, the bank-routing
// helper and the MCP `mode` argument — must refuse, and the flip itself has to
// be audited. Demo mode only: no auth headers, the seeded demo account.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { AccountSettingsSchema, ALL_MEMBER_PERMISSIONS } from '@hearth/shared';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { buildApp } from '../app';
import { prisma } from '../lib/prisma';
import { getDemoAccountId, getDemoHomeAccountId, homeAccountIdOrRefuse } from '../plugins/auth';
import { homeSpaceIdOf } from '../services/bank-routing.service';
import { createMcpServer } from '../mcp/index';
import { deniedTools } from '../ai/tools';

const HOME = { 'x-account-mode': 'home' };

let app: FastifyInstance;
let accountId: string;

beforeAll(async () => {
  app = await buildApp();
  accountId = await getDemoAccountId();
});

afterAll(async () => {
  await prisma.account.update({ where: { id: accountId }, data: { homeEnabled: true } });
  await prisma.auditLog.deleteMany({
    where: { accountId, action: { in: ['account.home_enabled', 'account.home_disabled'] } },
  });
  await app.close();
});

describe('Home tab setting', () => {
  it('reports homeEnabled on GET /settings/account', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/settings/account' });
    expect(res.statusCode).toBe(200);
    expect(AccountSettingsSchema.parse(res.json()).homeEnabled).toBe(true);
  });

  it('turns Home off and audits it', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/v1/settings/account',
      payload: { homeEnabled: false },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().homeEnabled).toBe(false);

    const audit = await prisma.auditLog.findFirst({
      where: { accountId, action: 'account.home_disabled', actor: 'user' },
    });
    expect(audit).not.toBeNull();
  });

  it('refuses Home-mode requests while off', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/properties',
      headers: HOME,
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('home_disabled');
  });

  it('refuses creating the home space while off', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/home/space',
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('home_disabled');
  });

  it('routes nothing to Home while off', async () => {
    expect(await homeSpaceIdOf(accountId)).toBeNull();
  });

  it('MCP mode home is refused while off', async () => {
    const server = createMcpServer({
      accountId,
      allowWrites: false,
      resolveSpace: async (mode) => ({
        accountId:
          mode === 'home' ? await homeAccountIdOrRefuse(await getDemoHomeAccountId()) : accountId,
        deniedTools: deniedTools('owner', [...ALL_MEMBER_PERMISSIONS], mode),
      }),
    });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'home-toggle-test', version: '1.0.0' });
    await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);

    const result = (await client.callTool({
      name: 'list_properties',
      arguments: { mode: 'home' },
    })) as {
      isError?: boolean;
      content: Array<{ type: string; text: string }>;
    };
    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain('turned off');

    await client.close();
    await server.close();
  });

  it('PATCH with the same value writes no new audit row', async () => {
    const before = await prisma.auditLog.count({
      where: { accountId, action: 'account.home_disabled' },
    });

    const res = await app.inject({
      method: 'PATCH',
      url: '/api/v1/settings/account',
      payload: { homeEnabled: false },
    });
    expect(res.statusCode).toBe(200);

    expect(
      await prisma.auditLog.count({ where: { accountId, action: 'account.home_disabled' } }),
    ).toBe(before);
  });

  it('turning it back on restores Home with its data', async () => {
    const patch = await app.inject({
      method: 'PATCH',
      url: '/api/v1/settings/account',
      payload: { homeEnabled: true },
    });
    expect(patch.statusCode).toBe(200);

    const listed = await app.inject({
      method: 'GET',
      url: '/api/v1/properties',
      headers: HOME,
    });
    expect(listed.statusCode).toBe(200);

    expect(await homeSpaceIdOf(accountId)).toBe(await getDemoHomeAccountId());

    const audit = await prisma.auditLog.findFirst({
      where: { accountId, action: 'account.home_enabled' },
    });
    expect(audit).not.toBeNull();
  });
});
