// Home mode, sprint 1 (docs/PLAN-MYHOME.md, docs/sprints/home-mode-sprint-1.md):
// X-Account-Mode resolution, the Rental-only guards, home-space lifecycle,
// category scoping, tool denial, settings mirroring, deletion and the
// scheduler. Demo-mode tests first (seeded home space), then Supabase mode
// (real User rows). Provisioned accounts are cleaned up in afterAll.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { SignJWT } from 'jose';
import { buildApp } from '../app';
import { prisma } from '../lib/prisma';
import { resetAuthServiceCache } from '../services/auth.service';
import { resetAuthCache } from '../plugins/auth';
import { deniedTools, HOME_ONLY_TOOLS } from '../ai/tools';
import { hardDeleteAccount } from '../services/account.service';
import { runDailyJobs } from '../services/jobs.service';
import { DEMO_EMAIL, DEMO_HOME_ADDRESS, SEED_PROPERTIES } from '../../prisma/seed-constants';

const TEST_SECRET = 'test-jwt-secret-with-at-least-32-characters!';

const HOME = { 'x-account-mode': 'home' };

async function signToken(sub: string, email: string): Promise<string> {
  return new SignJWT({ email, aud: 'authenticated' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(sub)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(new TextEncoder().encode(TEST_SECRET));
}

/** Sign in a brand-new identity, forcing first-sight provisioning. */
async function provision(sub: string, email: string): Promise<string> {
  const token = await signToken(sub, email);
  const res = await app.inject({
    method: 'GET',
    url: '/api/v1/properties',
    headers: { authorization: `Bearer ${token}` },
  });
  expect(res.statusCode).toBe(200);
  return token;
}

function auth(token: string) {
  return { authorization: `Bearer ${token}` };
}

/** Home is opt-in (Account.homeEnabled): the owner turns it on first. */
async function enableHome(token: string): Promise<void> {
  const res = await app.inject({
    method: 'PATCH',
    url: '/api/v1/settings/account',
    headers: auth(token),
    payload: { homeEnabled: true },
  });
  expect(res.statusCode).toBe(200);
}

/** Routes that only exist for rental accounts — a home-mode caller gets 404. */
const RENTAL_ONLY: Array<[string, string]> = [
  ['GET', '/api/v1/tenants'],
  ['GET', '/api/v1/rent/tracker'],
  ['GET', '/api/v1/leases'],
  ['GET', '/api/v1/integrations'],
  ['PATCH', '/api/v1/settings/account'],
  ['GET', '/api/v1/team'],
];

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildApp();
});

afterAll(async () => {
  delete process.env.SUPABASE_JWT_SECRET;
  resetAuthServiceCache();
  resetAuthCache();
  await prisma.account.deleteMany({ where: { email: { endsWith: '@hometest.example' } } });
  await app.close();
});

describe('demo mode', () => {
  it('serves the seeded rental properties when no mode header is sent', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/properties' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toHaveLength(SEED_PROPERTIES.length);
  });

  it('scopes the property list to the single seeded home space in home mode', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/properties',
      headers: HOME,
    });
    expect(res.statusCode).toBe(200);
    const list = res.json();
    expect(list).toHaveLength(1);
    expect(list[0].addressLine1).toBe(DEMO_HOME_ADDRESS.addressLine1);
  });

  it('400s an unknown x-account-mode value', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/properties',
      headers: { 'x-account-mode': 'garage' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('invalid_account_mode');
  });

  it('404s every rental-only route in home mode', async () => {
    for (const [method, url] of RENTAL_ONLY) {
      const res = await app.inject({
        method: method as 'GET',
        url,
        headers: { ...HOME },
        payload: method === 'PATCH' ? { timezone: 'America/Chicago' } : undefined,
      });
      expect(res.statusCode, `${method} ${url}`).toBe(404);
      expect(res.json().error.code, `${method} ${url}`).toBe('not_available_in_mode');
    }
  });

  it('exposes the seeded home space in rental mode and hides it in home mode', async () => {
    const rental = await app.inject({ method: 'GET', url: '/api/v1/home/space' });
    expect(rental.statusCode).toBe(200);
    const space = rental.json().homeSpace;
    expect(space).not.toBeNull();
    expect(space.name).toBe('My Home');

    const home = await app.inject({
      method: 'GET',
      url: '/api/v1/home/space',
      headers: HOME,
    });
    expect(home.statusCode).toBe(404);
    expect(home.json().error.code).toBe('not_available_in_mode');
  });

  it('returns 200 with the same id when the home space already exists', async () => {
    const before = await app.inject({ method: 'GET', url: '/api/v1/home/space' });
    const existingId = before.json().homeSpace.id as string;

    const res = await app.inject({ method: 'POST', url: '/api/v1/home/space' });
    expect(res.statusCode).toBe(200);
    expect(res.json().homeSpace.id).toBe(existingId);
  });

  it('shows system categories in rental mode and only the home space rows in home mode', async () => {
    const rental = await app.inject({ method: 'GET', url: '/api/v1/categories' });
    expect(rental.statusCode).toBe(200);
    const rentalCategories = rental.json();
    expect(Array.isArray(rentalCategories)).toBe(true);
    expect(rentalCategories.some((c: { name: string }) => c.name === 'Rent')).toBe(true);
    expect(rentalCategories.some((c: { isSystem: boolean }) => c.isSystem === true)).toBe(true);

    const home = await app.inject({
      method: 'GET',
      url: '/api/v1/categories',
      headers: HOME,
    });
    expect(home.statusCode).toBe(200);
    const homeCategories = home.json();
    expect(Array.isArray(homeCategories)).toBe(true);
    expect(homeCategories.every((c: { isSystem: boolean }) => c.isSystem !== true)).toBe(true);
    expect(homeCategories.some((c: { name: string }) => c.name === 'Homeowners Insurance')).toBe(
      true,
    );
    expect(homeCategories.some((c: { name: string }) => c.name === 'Rent')).toBe(false);
  });

  it('mirrors a timezone change onto the home space, then restores the original', async () => {
    const before = await app.inject({ method: 'GET', url: '/api/v1/settings/account' });
    expect(before.statusCode).toBe(200);
    const original = before.json().timezone as string;

    const patch = await app.inject({
      method: 'PATCH',
      url: '/api/v1/settings/account',
      payload: { timezone: 'America/Chicago' },
    });
    expect(patch.statusCode).toBe(200);

    const space = await app.inject({ method: 'GET', url: '/api/v1/home/space' });
    const homeId = space.json().homeSpace.id as string;
    const [rentalAccount, homeAccount] = await Promise.all([
      prisma.account.findUniqueOrThrow({ where: { email: DEMO_EMAIL } }),
      prisma.account.findUniqueOrThrow({ where: { id: homeId } }),
    ]);
    expect(rentalAccount.timezone).toBe('America/Chicago');
    expect(homeAccount.timezone).toBe('America/Chicago');

    const restore = await app.inject({
      method: 'PATCH',
      url: '/api/v1/settings/account',
      payload: { timezone: original },
    });
    expect(restore.statusCode).toBe(200);
  });

  it('denies the rental-only tools in home mode and only the home-only ones in rental mode', () => {
    const homeDenied = deniedTools('owner', [], 'home');
    expect(homeDenied.has('list_tenants')).toBe(true);
    expect(homeDenied.has('record_rent_payment')).toBe(true);
    expect(homeDenied.has('list_transactions')).toBe(false);

    expect([...deniedTools('owner', [], 'rental')]).toEqual([...HOME_ONLY_TOOLS]);
  });

  it('the scheduler writes no reports for a home space', async () => {
    const space = await app.inject({ method: 'GET', url: '/api/v1/home/space' });
    expect(space.statusCode).toBe(200);
    const homeId = space.json().homeSpace.id as string;

    await runDailyJobs();

    expect(await prisma.report.count({ where: { accountId: homeId } })).toBe(0);
  });
});

describe('supabase mode', () => {
  beforeAll(() => {
    process.env.SUPABASE_JWT_SECRET = TEST_SECRET;
    resetAuthServiceCache();
    resetAuthCache();
  });

  afterAll(() => {
    delete process.env.SUPABASE_JWT_SECRET;
    resetAuthServiceCache();
    resetAuthCache();
  });

  it('provisions a rental account first, then walks the home-space lifecycle', async () => {
    const ownerToken = await provision('home-owner-1', 'owner1@hometest.example');
    const ownerUser = await prisma.user.findFirstOrThrow({
      where: { supabaseUserId: 'home-owner-1' },
    });

    // A first-seen identity is provisioned a RENTAL account, so there is no
    // home space yet.
    const empty = await app.inject({
      method: 'GET',
      url: '/api/v1/home/space',
      headers: auth(ownerToken),
    });
    expect(empty.statusCode).toBe(200);
    expect(empty.json().homeSpace).toBeNull();

    const before = await app.inject({
      method: 'GET',
      url: '/api/v1/properties',
      headers: { ...auth(ownerToken), ...HOME },
    });
    expect(before.statusCode).toBe(404);
    expect(before.json().error.code).toBe('home_space_not_found');

    await enableHome(ownerToken);

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/home/space',
      headers: auth(ownerToken),
    });
    expect(created.statusCode).toBe(201);
    const homeId = created.json().homeSpace.id as string;
    expect(homeId).toBeTruthy();

    const again = await app.inject({
      method: 'POST',
      url: '/api/v1/home/space',
      headers: auth(ownerToken),
    });
    expect(again.statusCode).toBe(200);
    expect(again.json().homeSpace.id).toBe(homeId);

    const listed = await app.inject({
      method: 'GET',
      url: '/api/v1/properties',
      headers: { ...auth(ownerToken), ...HOME },
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json()).toEqual([]);

    const audit = await prisma.auditLog.findFirst({
      where: {
        accountId: ownerUser.accountId,
        action: 'home_space.created',
        entityId: homeId,
      },
    });
    expect(audit).not.toBeNull();
  });

  it('403s a team member in home mode and on the home-space write', async () => {
    const ownerToken = await provision('home-owner-2', 'owner2@hometest.example');
    await enableHome(ownerToken);

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/home/space',
      headers: auth(ownerToken),
    });
    expect(created.statusCode).toBe(201);

    const invited = await app.inject({
      method: 'POST',
      url: '/api/v1/team/invites',
      headers: auth(ownerToken),
      payload: { email: 'member2@hometest.example', permissions: [] },
    });
    expect(invited.statusCode).toBe(201);

    const memberToken = await provision('home-member-2', 'member2@hometest.example');

    const rental = await app.inject({
      method: 'GET',
      url: '/api/v1/properties',
      headers: auth(memberToken),
    });
    expect(rental.statusCode).toBe(200);

    const denied = await app.inject({
      method: 'GET',
      url: '/api/v1/properties',
      headers: { ...auth(memberToken), ...HOME },
    });
    expect(denied.statusCode).toBe(403);
    expect(denied.json().error.code).toBe('forbidden');

    // Rental mode, so this exercises the route's requireOwner guard rather
    // than the home-mode membership check above.
    const write = await app.inject({
      method: 'POST',
      url: '/api/v1/home/space',
      headers: auth(memberToken),
    });
    expect(write.statusCode).toBe(403);
    expect(write.json().error.code).toBe('forbidden');
  });

  it('hard-deleting the rental account deletes the home space and logs both ids', async () => {
    const ownerToken = await provision('home-owner-3', 'owner3@hometest.example');
    await enableHome(ownerToken);

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/home/space',
      headers: auth(ownerToken),
    });
    expect(created.statusCode).toBe(201);
    const homeId = created.json().homeSpace.id as string;

    const rentalUser = await prisma.user.findFirstOrThrow({
      where: { supabaseUserId: 'home-owner-3', account: { type: 'rental' } },
    });
    const rentalId = rentalUser.accountId;

    await hardDeleteAccount(rentalId);

    expect(await prisma.account.findUnique({ where: { id: rentalId } })).toBeNull();
    expect(await prisma.account.findUnique({ where: { id: homeId } })).toBeNull();

    const logs = await prisma.deletionLog.findMany({
      where: { accountId: { in: [rentalId, homeId] } },
    });
    expect(logs).toHaveLength(2);
  });
});
