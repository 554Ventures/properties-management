// Home mode, sprint 3 (docs/sprints/home-mode-sprint-3.md): bank routing —
// which side a bank row lands on, the move action between sides, and the
// Home assistant's tool list. Two dedicated accounts (one without a home
// space, one with) keep the routing rules exercised against a clean ledger,
// and the demo owner covers the Settings endpoints.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { BankAccountListSchema, MoveTransactionResponseSchema } from '@hearth/shared';
import { buildApp } from '../app';
import { prisma } from '../lib/prisma';
import * as integrationService from '../services/integration.service';
import { createHomeSpace } from '../services/home-space.service';
import { importFromBank, moveToOtherSide } from '../services/transaction.service';
import {
  listBankAccounts,
  recordSeenBankAccounts,
  setBankAccountSide,
} from '../services/bank-routing.service';
import { MOCK_PLAID_CARD_ID, MOCK_PLAID_CHECKING_ID } from '../integrations/mock/mock-plaid';
import { anthropicToolDefs, deniedTools, HOME_ONLY_TOOLS } from '../ai/tools';
import { MockAiClient } from '../ai/mock';

const HOME = { 'x-account-mode': 'home' };

let app: FastifyInstance;
let soloId: string;
let routedId: string;
let homeId: string;
let integrationId: string;

beforeAll(async () => {
  app = await buildApp();
  const solo = await prisma.account.create({
    data: { name: 'Solo Rental', email: 'solo@homesprint3.example' },
  });
  const routed = await prisma.account.create({
    data: {
      name: 'Routed Rental',
      email: 'routed@homesprint3.example',
      homeEnabled: true,
    },
  });
  soloId = solo.id;
  routedId = routed.id;
});

afterAll(async () => {
  // Cascades both accounts' home spaces, routes and audit rows.
  await prisma.account.deleteMany({ where: { email: { endsWith: '@homesprint3.example' } } });
  await app.close();
});

// Rewind the mock cursor so the initial batch replays on the next import.
async function resetCursor(integrationId: string) {
  const row = await prisma.integration.findUniqueOrThrow({ where: { id: integrationId } });
  const config = JSON.parse(row.configJson) as { cursor: string | null };
  config.cursor = null;
  await prisma.integration.update({
    where: { id: integrationId },
    data: { configJson: JSON.stringify(config) },
  });
}

describe('bank routing without a home space', () => {
  it('imports exactly as before and records the bank accounts it saw', async () => {
    await integrationService.exchangePublicToken(soloId, 'mock-public-token');
    const first = await importFromBank(soloId);
    expect(first).toEqual({ imported: 4, skipped: 0, updated: 0, removed: 0 });

    // Nothing was split off: the whole batch still lives on the rental side.
    expect(
      await prisma.transaction.count({
        where: { externalId: { startsWith: 'plaid_mock_' }, accountId: soloId },
      }),
    ).toBe(4);
    expect(await prisma.bankImportRoute.count({ where: { parentAccountId: soloId } })).toBe(0);

    const listed = BankAccountListSchema.parse(await listBankAccounts(soloId));
    expect(listed.bankAccounts).toHaveLength(2);
    expect(listed.bankAccounts.every((a) => a.side === 'rental')).toBe(true);
    expect(listed.homeSpaceExists).toBe(false);
    expect(listed.bankAccounts.map((a) => a.mask).sort()).toEqual(['0000', '9876']);
  });

  it('refuses to move a row when there is no home space', async () => {
    const tx = await prisma.transaction.findFirstOrThrow({
      where: { accountId: soloId, externalId: { startsWith: 'plaid_mock_' } },
    });
    await expect(moveToOtherSide(soloId, tx.id)).rejects.toThrow(/set up Home/);
  });
});

describe('bank routing with a home space', () => {
  beforeAll(async () => {
    const { homeSpace } = await createHomeSpace(routedId, null);
    homeId = homeSpace.id;
    const integration = await integrationService.exchangePublicToken(routedId, 'mock-public-token');
    integrationId = integration.id;
    await recordSeenBankAccounts(integrationId, [
      { id: MOCK_PLAID_CHECKING_ID, name: 'Demo Checking', mask: '0000' },
      { id: MOCK_PLAID_CARD_ID, name: 'Demo Visa', mask: '9876' },
    ]);
    const card = await prisma.bankAccountRoute.findFirstOrThrow({
      where: { integrationId, bankAccountId: MOCK_PLAID_CARD_ID },
    });
    await setBankAccountSide(routedId, card.id, 'home');
  });

  it("sends the Home bank account's rows to the home space and the rest to rental", async () => {
    const first = await importFromBank(routedId);
    expect(first).toEqual({ imported: 4, skipped: 0, updated: 0, removed: 0 });

    const card = await prisma.transaction.findFirstOrThrow({
      where: { accountId: homeId, externalId: 'plaid_mock_2' },
    });
    expect(card).toMatchObject({ status: 'pending_review' });
    for (const externalId of ['plaid_mock_1', 'plaid_mock_3', 'plaid_mock_4']) {
      const row = await prisma.transaction.findFirstOrThrow({
        where: { accountId: routedId, externalId },
      });
      expect(row).toMatchObject({ accountId: routedId });
    }

    const routes = await prisma.bankImportRoute.findMany({
      where: { parentAccountId: routedId },
    });
    expect(routes).toHaveLength(4);
    expect(routes.every((r) => r.routedBy === 'rule')).toBe(true);
    const cardRoute = routes.find((r) => r.externalId === 'plaid_mock_2');
    expect(cardRoute?.routedToAccountId).toBe(homeId);
  });

  it('records the side change in the audit log', async () => {
    const audit = await prisma.auditLog.findFirst({
      where: { accountId: routedId, action: 'bank_account.side_changed' },
    });
    expect(audit).not.toBeNull();
  });

  it('applies bank modifications and removals on the side the row lives on', async () => {
    const second = await importFromBank(routedId);
    expect(second).toEqual({ imported: 0, skipped: 0, updated: 1, removed: 1 });

    const posted = await prisma.transaction.findFirstOrThrow({
      where: { accountId: routedId, externalId: 'plaid_mock_1' },
    });
    expect(posted.description).toContain('POSTED');
    expect(
      await prisma.transaction.findFirst({
        where: { accountId: { in: [routedId, homeId] }, externalId: 'plaid_mock_3' },
      }),
    ).toBeNull();
  });

  it('moves a row to the other side and never re-imports it on the old one', async () => {
    const tx = await prisma.transaction.findFirstOrThrow({
      where: { accountId: homeId, externalId: 'plaid_mock_2' },
    });
    const moved = MoveTransactionResponseSchema.parse(await moveToOtherSide(homeId, tx.id));
    expect(moved).toMatchObject({ transactionId: tx.id, movedTo: 'rental' });

    const after = await prisma.transaction.findUniqueOrThrow({ where: { id: tx.id } });
    expect(after).toMatchObject({
      accountId: routedId,
      status: 'pending_review',
      categoryId: null,
    });

    const route = await prisma.bankImportRoute.findFirstOrThrow({
      where: { parentAccountId: routedId, externalId: 'plaid_mock_2' },
    });
    expect(route).toMatchObject({ routedBy: 'user', routedToAccountId: routedId });

    const movedOut = await prisma.auditLog.findFirst({
      where: { accountId: homeId, action: 'transaction.moved_out', entityId: tx.id },
    });
    const movedIn = await prisma.auditLog.findFirst({
      where: { accountId: routedId, action: 'transaction.moved_in', entityId: tx.id },
    });
    expect(movedOut).not.toBeNull();
    expect(movedIn).not.toBeNull();

    // A replayed initial batch must not resurrect a second copy on the old side.
    await resetCursor(integrationId);
    const again = await importFromBank(routedId);
    expect(again).toEqual({ imported: 1, skipped: 3, updated: 0, removed: 0 });
    expect(
      await prisma.transaction.count({
        where: { externalId: 'plaid_mock_2', accountId: { in: [routedId, homeId] } },
      }),
    ).toBe(1);
  });
});

describe('Settings → Bank routes', () => {
  it("GET /bank-accounts lists the demo owner's bank accounts", async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/bank-accounts' });
    expect(res.statusCode).toBe(200);
    const listed = BankAccountListSchema.parse(res.json());

    const homeSide = await app.inject({
      method: 'GET',
      url: '/api/v1/bank-accounts',
      headers: HOME,
    });
    expect(homeSide.statusCode).toBe(200);
    expect(BankAccountListSchema.parse(homeSide.json())).toEqual(listed);
  });

  it('PUT /bank-accounts/:id 404s an unknown id', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: '/api/v1/bank-accounts/does-not-exist',
      payload: { side: 'home' },
    });
    expect(res.statusCode).toBe(404);
  });

  it('PUT /bank-accounts/:id rejects a bad side', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: '/api/v1/bank-accounts/does-not-exist',
      payload: { side: 'garage' },
    });
    expect(res.statusCode).toBe(400);
  });
});

describe('Home assistant tools', () => {
  async function toolUseNames(
    text: string,
    tools: ReturnType<typeof anthropicToolDefs>,
  ): Promise<string[]> {
    const names: string[] = [];
    for await (const event of new MockAiClient().stream({
      system: [],
      messages: [{ role: 'user', content: text }],
      tools,
    })) {
      const e = event as { type?: string; name?: string };
      if (e.type === 'tool_use' && e.name) names.push(e.name);
    }
    return names;
  }

  it('offers get_home_summary only on the Home side', () => {
    const rental = anthropicToolDefs('rental').map((t) => t.name);
    const home = anthropicToolDefs('home').map((t) => t.name);
    expect(rental).not.toContain('get_home_summary');
    expect(home).toContain('get_home_summary');
    expect(deniedTools('owner', [], 'rental').has('get_home_summary')).toBe(true);
    expect(deniedTools('owner', [], 'home').has('get_home_summary')).toBe(false);
    expect(HOME_ONLY_TOOLS.has('get_home_summary')).toBe(true);
  });

  it('the offline assistant answers Home questions with the home summary tool', async () => {
    const question = "What's my home equity?";
    const home = await toolUseNames(question, anthropicToolDefs('home'));
    expect(home[0]).toBe('get_home_summary');

    const rental = await toolUseNames(question, anthropicToolDefs('rental'));
    expect(rental[0]).not.toBe('get_home_summary');
  });
});
