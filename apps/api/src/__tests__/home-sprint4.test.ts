// Home mode, sprint 4 (docs/sprints/home-mode-sprint-4.md): the shared-account
// router and the "Which side?" inbox. Two dedicated accounts (one with a home
// space, one without) keep the routing rules, the inbox listing and the route
// action exercised against a clean ledger, and a member token covers the
// owner-only guard on the inbox endpoints.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { SignJWT } from 'jose';
import { BankInboxResponseSchema } from '@hearth/shared';
import { buildApp } from '../app';
import { prisma } from '../lib/prisma';
import { resetAuthServiceCache } from '../services/auth.service';
import * as integrationService from '../services/integration.service';
import { createHomeSpace } from '../services/home-space.service';
import {
  descriptorNamesProperty,
  learnVendorRoute,
  recordSeenBankAccounts,
  resolveImportTarget,
  setBankAccountSide,
} from '../services/bank-routing.service';
import {
  getReviewQueue,
  importFromBank,
  listBankInbox,
  moveToOtherSide,
  routeBankInboxItem,
} from '../services/transaction.service';
import { MOCK_PLAID_CARD_ID, MOCK_PLAID_CHECKING_ID } from '../integrations/mock/mock-plaid';

const HOME = { 'x-account-mode': 'home' };
const TEST_SECRET = 'test-jwt-secret-with-at-least-32-characters!';

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildApp();
});

afterAll(async () => {
  // Cascades every sprint-4 account's home spaces, routes, memories and audit rows.
  await prisma.account.deleteMany({ where: { email: { endsWith: '@homesprint4.example' } } });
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

function bankRow(
  externalId: string,
  description: string,
  vendor: string | null,
  amountCents: number,
  type: 'expense' | 'income',
  date: string,
  bankAccountId: string = MOCK_PLAID_CHECKING_ID,
) {
  return {
    externalId,
    bankAccountId,
    date: new Date(`${date}T12:00:00Z`),
    description,
    vendor,
    amountCents,
    type,
  };
}

describe('descriptorNamesProperty', () => {
  const property = { nickname: 'Maple Duplex', addressLine1: '412 Maple Ave' };

  it('matches a descriptor that names the property by nickname or by address', () => {
    expect(descriptorNamesProperty(property, 'ACE HARDWARE 412 MAPLE AVE')).toBe(true);
    expect(descriptorNamesProperty(property, 'MAPLE DUPLEX WATER')).toBe(true);
  });

  it('ignores a descriptor that only shares a stray token', () => {
    expect(descriptorNamesProperty(property, 'MAPLE SYRUP CO')).toBe(false);
    expect(descriptorNamesProperty(property, '412 OAK ST')).toBe(false);
  });

  it('never matches on a one-letter nickname', () => {
    expect(
      descriptorNamesProperty(
        { nickname: 'A', addressLine1: '412 Maple Ave' },
        'UNIT A LAUNDRY',
      ),
    ).toBe(false);
  });
});

describe('resolveImportTarget on a shared bank account', () => {
  let routerId: string;
  let routerHomeId: string;
  let routerIntegrationId: string;

  beforeAll(async () => {
    const account = await prisma.account.create({
      data: {
        name: 'Router Rental',
        email: 'router@homesprint4.example',
        homeEnabled: true,
      },
    });
    routerId = account.id;
    const { homeSpace } = await createHomeSpace(routerId, null);
    routerHomeId = homeSpace.id;
    const integration = await integrationService.exchangePublicToken(routerId, 'mock-public-token');
    routerIntegrationId = integration.id;
    await recordSeenBankAccounts(routerIntegrationId, [
      { id: MOCK_PLAID_CHECKING_ID, name: 'Demo Checking', mask: '0000' },
      { id: MOCK_PLAID_CARD_ID, name: 'Demo Visa', mask: '9876' },
    ]);
    const checking = await prisma.bankAccountRoute.findFirstOrThrow({
      where: { integrationId: routerIntegrationId, bankAccountId: MOCK_PLAID_CHECKING_ID },
    });
    await setBankAccountSide(routerId, checking.id, 'shared');
  });

  it('routes a row that matches a mortgage template to that template’s account', async () => {
    const property = await prisma.property.create({
      data: {
        accountId: routerHomeId,
        nickname: 'Elm House',
        addressLine1: '9 Elm St',
        city: 'Springfield',
        state: 'IL',
        zip: '62704',
      },
    });
    const mortgage = await prisma.mortgage.create({
      data: {
        accountId: routerHomeId,
        propertyId: property.id,
        lender: 'Northside Home Loans',
        balanceCents: 40000000,
        balanceAsOfDate: new Date('2026-01-01T00:00:00Z'),
      },
    });
    await prisma.recurringTemplate.create({
      data: {
        accountId: routerHomeId,
        description: 'Mortgage',
        type: 'expense',
        amountCents: 250000,
        cadence: 'monthly',
        anchorDate: new Date('2026-01-01T00:00:00Z'),
        mortgageId: mortgage.id,
      },
    });

    const onTime = await resolveImportTarget(
      routerId,
      routerHomeId,
      routerIntegrationId,
      bankRow('hs4-mortgage-1', 'NORTHSIDE HOME LOANS PMT', 'Northside', 250000, 'expense', '2026-11-03'),
    );
    expect(onTime).toEqual({ kind: 'account', accountId: routerHomeId, reason: 'mortgage' });

    const late = await resolveImportTarget(
      routerId,
      routerHomeId,
      routerIntegrationId,
      bankRow('hs4-mortgage-2', 'NORTHSIDE HOME LOANS PMT', 'Northside', 250000, 'expense', '2026-11-15'),
    );
    expect(late).toEqual({ kind: 'inbox' });

    const wrongAmount = await resolveImportTarget(
      routerId,
      routerHomeId,
      routerIntegrationId,
      bankRow('hs4-mortgage-3', 'NORTHSIDE HOME LOANS PMT', 'Northside', 250001, 'expense', '2026-11-01'),
    );
    expect(wrongAmount).toEqual({ kind: 'inbox' });
  });

  it('routes an income row that names a tenant to the rental side', async () => {
    const property = await prisma.property.create({
      data: {
        accountId: routerId,
        nickname: 'Birch House',
        addressLine1: '77 Birch Rd',
        city: 'Springfield',
        state: 'IL',
        zip: '62702',
      },
    });
    await prisma.tenant.create({
      data: {
        accountId: routerId,
        fullName: 'Tunde Okafor',
        email: null,
        phone: null,
      },
    });

    const target = await resolveImportTarget(
      routerId,
      routerHomeId,
      routerIntegrationId,
      bankRow('hs4-rent-1', 'ZELLE FROM OKAFOR T', 'ACH transfer', 115000, 'income', '2026-11-05'),
    );
    expect(target).toEqual({ kind: 'account', accountId: routerId, reason: 'rent' });
  });

  it('remembers a vendor route once it has been taught', async () => {
    await learnVendorRoute(routerId, { vendor: 'Con Edison', description: 'CON ED' }, 'home');
    const first = await resolveImportTarget(
      routerId,
      routerHomeId,
      routerIntegrationId,
      bankRow('hs4-memory-1', 'CON ED', 'Con Edison', 8800, 'expense', '2026-11-06'),
    );
    expect(first).toEqual({ kind: 'account', accountId: routerHomeId, reason: 'memory' });

    await learnVendorRoute(routerId, { vendor: 'Con Edison', description: 'CON ED' }, 'rental');
    const second = await resolveImportTarget(
      routerId,
      routerHomeId,
      routerIntegrationId,
      bankRow('hs4-memory-2', 'CON ED', 'Con Edison', 8800, 'expense', '2026-11-06'),
    );
    expect(second).toEqual({ kind: 'account', accountId: routerId, reason: 'memory' });

    const memory = await prisma.vendorRouteMemory.findFirstOrThrow({
      where: { parentAccountId: routerId, side: 'rental' },
    });
    expect(memory).toMatchObject({ side: 'rental', hitCount: 1 });
  });

  it('routes a row whose descriptor names a rental property to the rental side', async () => {
    await prisma.property.create({
      data: {
        accountId: routerId,
        nickname: 'Maple Duplex',
        addressLine1: '412 Maple Ave',
        city: 'Springfield',
        state: 'IL',
        zip: '62703',
      },
    });

    const target = await resolveImportTarget(
      routerId,
      routerHomeId,
      routerIntegrationId,
      bankRow('hs4-property-1', 'ACE HARDWARE 412 MAPLE', null, 6420, 'expense', '2026-11-07'),
    );
    expect(target).toEqual({ kind: 'account', accountId: routerId, reason: 'property' });
  });

  it('queues a row with no signal at all', async () => {
    const target = await resolveImportTarget(
      routerId,
      routerHomeId,
      routerIntegrationId,
      bankRow('hs4-nosignal-1', 'TRADER JOES #55', "Trader Joe's", 4225, 'expense', '2026-11-08'),
    );
    expect(target).toEqual({ kind: 'inbox' });
  });

  it('routes a non-shared account’s rows to its own side with no reason', async () => {
    const target = await resolveImportTarget(
      routerId,
      routerHomeId,
      routerIntegrationId,
      bankRow(
        'hs4-card-1',
        'TRADER JOES #55',
        "Trader Joe's",
        4225,
        'expense',
        '2026-11-08',
        MOCK_PLAID_CARD_ID,
      ),
    );
    expect(target).toEqual({ kind: 'account', accountId: routerId, reason: null });
  });
});

describe('the "Which side?" inbox', () => {
  let inboxId: string;
  let inboxHomeId: string;
  let inboxIntegrationId: string;

  beforeAll(async () => {
    const account = await prisma.account.create({
      data: {
        name: 'Inbox Rental',
        email: 'inbox@homesprint4.example',
        homeEnabled: true,
      },
    });
    inboxId = account.id;
    const { homeSpace } = await createHomeSpace(inboxId, null);
    inboxHomeId = homeSpace.id;
    const integration = await integrationService.exchangePublicToken(inboxId, 'mock-public-token');
    inboxIntegrationId = integration.id;
    await recordSeenBankAccounts(inboxIntegrationId, [
      { id: MOCK_PLAID_CHECKING_ID, name: 'Demo Checking', mask: '0000' },
      { id: MOCK_PLAID_CARD_ID, name: 'Demo Visa', mask: '9876' },
    ]);
    for (const bankAccountId of [MOCK_PLAID_CHECKING_ID, MOCK_PLAID_CARD_ID]) {
      const route = await prisma.bankAccountRoute.findFirstOrThrow({
        where: { integrationId: inboxIntegrationId, bankAccountId },
      });
      await setBankAccountSide(inboxId, route.id, 'shared');
    }
    const property = await prisma.property.create({
      data: {
        accountId: inboxId,
        nickname: 'Birch House',
        addressLine1: '77 Birch Rd',
        city: 'Springfield',
        state: 'IL',
        zip: '62702',
      },
    });
    await prisma.tenant.create({
      data: {
        accountId: inboxId,
        fullName: 'Tunde Okafor',
        email: null,
        phone: null,
      },
    });
  });

  it('imports the first batch and queues everything the rules could not place', async () => {
    const first = await importFromBank(inboxId);
    expect(first).toEqual({ imported: 4, skipped: 0, updated: 0, removed: 0 });

    const rent = await prisma.transaction.findFirstOrThrow({
      where: { accountId: inboxId, externalId: 'plaid_mock_4' },
    });
    expect(rent).toMatchObject({ status: 'pending_review' });
    const route = await prisma.bankImportRoute.findFirstOrThrow({
      where: { parentAccountId: inboxId, externalId: 'plaid_mock_4' },
    });
    expect(route).toMatchObject({ reason: 'rent' });

    for (const externalId of ['plaid_mock_1', 'plaid_mock_2', 'plaid_mock_3']) {
      expect(
        await prisma.transaction.count({
          where: { externalId, accountId: { in: [inboxId, inboxHomeId] } },
        }),
      ).toBe(0);
      expect(
        await prisma.unroutedBankTransaction.count({
          where: { parentAccountId: inboxId, externalId },
        }),
      ).toBe(1);
    }

    const queued = await prisma.auditLog.findFirst({
      where: { accountId: inboxId, action: 'bank_inbox.queued' },
    });
    expect(queued).not.toBeNull();
  });

  it('lists the same inbox on both sides', async () => {
    const fromRental = await listBankInbox(inboxId);
    const fromHome = await listBankInbox(inboxHomeId);
    expect(fromHome).toEqual(fromRental);

    const parsed = BankInboxResponseSchema.parse(fromRental);
    expect(parsed.total).toBe(3);
    expect(
      parsed.items.every((i) => ['Demo Checking', 'Demo Visa'].includes(i.bankAccountName ?? '')),
    ).toBe(true);
  });

  it('applies the feed’s modifications and removals to the inbox', async () => {
    const second = await importFromBank(inboxId);
    expect(second).toEqual({ imported: 0, skipped: 0, updated: 1, removed: 1 });

    const posted = await prisma.unroutedBankTransaction.findFirstOrThrow({
      where: { parentAccountId: inboxId, externalId: 'plaid_mock_1' },
    });
    expect(posted.description).toContain('POSTED');
    expect(
      await prisma.unroutedBankTransaction.findFirst({
        where: { parentAccountId: inboxId, externalId: 'plaid_mock_3' },
      }),
    ).toBeNull();
  });

  it('routes an inbox row to the other side and clears it from the inbox', async () => {
    const parked = await prisma.unroutedBankTransaction.findFirstOrThrow({
      where: { parentAccountId: inboxId, externalId: 'plaid_mock_2' },
    });
    const routed = await routeBankInboxItem(inboxId, parked.id, 'home');
    expect(routed.routedTo).toBe('home');

    const tx = await prisma.transaction.findFirstOrThrow({
      where: { accountId: inboxHomeId, externalId: 'plaid_mock_2' },
    });
    expect(tx).toMatchObject({ status: 'pending_review' });

    const route = await prisma.bankImportRoute.findFirstOrThrow({
      where: { parentAccountId: inboxId, externalId: 'plaid_mock_2' },
    });
    expect(route).toMatchObject({ routedBy: 'user', reason: null });

    expect(
      await prisma.vendorRouteMemory.count({ where: { parentAccountId: inboxId, side: 'home' } }),
    ).toBeGreaterThan(0);
    expect(
      await prisma.unroutedBankTransaction.findFirst({
        where: { parentAccountId: inboxId, externalId: 'plaid_mock_2' },
      }),
    ).toBeNull();

    const audit = await prisma.auditLog.findFirst({
      where: { accountId: inboxHomeId, action: 'bank_inbox.routed' },
    });
    expect(audit).not.toBeNull();
  });

  it('shows the shared route reason in the review queue and clears it after a move', async () => {
    const rent = await prisma.transaction.findFirstOrThrow({
      where: { accountId: inboxId, externalId: 'plaid_mock_4' },
    });
    const queue = await getReviewQueue(inboxId);
    const item = queue.items.find((i) => i.id === rent.id);
    expect(item).toBeDefined();
    expect(item?.sharedRouteReason).toBe('rent');

    await moveToOtherSide(inboxId, item!.id);
    const homeQueue = await getReviewQueue(inboxHomeId);
    const moved = homeQueue.items.find((i) => i.id === rent.id);
    expect(moved).toBeDefined();
    expect(moved?.sharedRouteReason).toBeNull();
  });

  it('never duplicates a row across a replay', async () => {
    await resetCursor(inboxIntegrationId);
    await importFromBank(inboxId);

    for (const externalId of ['plaid_mock_1', 'plaid_mock_2', 'plaid_mock_3', 'plaid_mock_4']) {
      const txCount = await prisma.transaction.count({
        where: { externalId, accountId: { in: [inboxId, inboxHomeId] } },
      });
      const inboxCount = await prisma.unroutedBankTransaction.count({
        where: { parentAccountId: inboxId, externalId },
      });
      expect(txCount + inboxCount).toBeLessThanOrEqual(1);
    }
  });

  it('rejects an unknown inbox id', async () => {
    await expect(routeBankInboxItem(inboxId, 'hs4-does-not-exist', 'home')).rejects.toThrow(
      /not found/i,
    );
  });

  it('refuses to route to a side with no home space', async () => {
    const account = await prisma.account.create({
      data: { name: 'No Home Rental', email: 'nohome@homesprint4.example' },
    });
    const integration = await integrationService.exchangePublicToken(account.id, 'mock-public-token');
    const queued = await prisma.unroutedBankTransaction.create({
      data: {
        parentAccountId: account.id,
        integrationId: integration.id,
        externalId: 'hs4-no-home-1',
        bankAccountId: MOCK_PLAID_CHECKING_ID,
        date: new Date('2026-11-05T00:00:00Z'),
        amountCents: 1200,
        type: 'expense',
        description: 'CORNER MARKET',
        vendor: 'Corner Market',
      },
    });

    await expect(routeBankInboxItem(account.id, queued.id, 'home')).rejects.toThrow(/set up Home/);
  });
});

describe('the bank inbox routes', () => {
  it('GET /bank-inbox lists the demo owner’s inbox', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/bank-inbox' });
    expect(res.statusCode).toBe(200);
    expect(BankInboxResponseSchema.parse(res.json())).toBeTruthy();

    const homeSide = await app.inject({
      method: 'GET',
      url: '/api/v1/bank-inbox',
      headers: HOME,
    });
    expect(homeSide.statusCode).toBe(200);
    expect(BankInboxResponseSchema.parse(homeSide.json())).toBeTruthy();
  });

  it('POST /bank-inbox/:id/route 404s an unknown id', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/bank-inbox/nope/route',
      payload: { side: 'home' },
    });
    expect(res.statusCode).toBe(404);
  });

  it('POST /bank-inbox/:id/route rejects a bad side', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/bank-inbox/nope/route',
      payload: { side: 'shared' },
    });
    expect(res.statusCode).toBe(400);
  });
});

describe('the bank inbox routes are owner-only', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    process.env.SUPABASE_JWT_SECRET = TEST_SECRET;
    resetAuthServiceCache();
    app = await buildApp();
    const account = await prisma.account.create({
      data: { name: 'Member Rental', email: 'member@homesprint4.example' },
    });
    await prisma.user.create({
      data: {
        accountId: account.id,
        supabaseUserId: 'hs4-member',
        email: 'member@homesprint4.example',
        role: 'member',
        permissionsJson: '[]',
      },
    });
  });

  afterAll(async () => {
    delete process.env.SUPABASE_JWT_SECRET;
    resetAuthServiceCache();
    await app.close();
  });

  it('a member of an account gets 403 on the inbox', async () => {
    const token = await new SignJWT({
      email: 'member@homesprint4.example',
      aud: 'authenticated',
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('hs4-member')
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode(TEST_SECRET));

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/bank-inbox',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(403);
  });
});
