// Home mode, sprint 2 (docs/sprints/home-mode-sprint-2.md): the house profile
// and summary endpoints, the Home assistant's tool list and prompt, and the
// household category suggestions. Demo mode, against the seeded home space.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  HomeProfileSchema,
  HomeProfileStatusSchema,
  HomeSummarySchema,
  type HomeProfile,
} from '@hearth/shared';
import { buildApp } from '../app';
import { prisma } from '../lib/prisma';
import { anthropicToolDefs, HOME_ONLY_TOOLS, RENTAL_ONLY_TOOLS } from '../ai/tools';
import { buildSystemPrompt } from '../ai/prompts';
import { suggestCategory } from '../services/transaction.service';
import {
  DEMO_HOME_ADDRESS,
  DEMO_HOME_PURCHASE_CENTS,
  DEMO_HOME_VALUATION_CENTS,
} from '../../prisma/seed-constants';

const HOME = { 'x-account-mode': 'home' };

let app: FastifyInstance;
let homeAccountId: string;
let original: HomeProfile;

beforeAll(async () => {
  app = await buildApp();
  const home = await prisma.account.findFirstOrThrow({ where: { type: 'home' } });
  homeAccountId = home.id;
});

afterAll(async () => {
  // Put the seeded house back exactly as the seed left it.
  if (original) {
    await prisma.property.update({
      where: { id: original.propertyId },
      data: {
        nickname: original.nickname,
        addressLine1: original.addressLine1,
        city: original.city,
        state: original.state,
        zip: original.zip,
        acquisitionDate: original.purchaseDate ? new Date(original.purchaseDate) : null,
        acquisitionCostCents: original.purchasePriceCents,
      },
    });
  }
  await app.close();
});

describe('home profile + summary', () => {
  it('serves the seeded house as the home profile', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/home/profile', headers: HOME });
    expect(res.statusCode).toBe(200);
    const { profile } = HomeProfileStatusSchema.parse(res.json());
    expect(profile).not.toBeNull();
    original = profile!;
    expect(profile!.addressLine1).toBe(DEMO_HOME_ADDRESS.addressLine1);
    expect(profile!.purchasePriceCents).toBe(DEMO_HOME_PURCHASE_CENTS);
  });

  it('404s the Home endpoints on the Rental side', async () => {
    for (const url of ['/api/v1/home/profile', '/api/v1/home/summary']) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode).toBe(404);
      expect(res.json().error.code).toBe('not_available_in_mode');
    }
  });

  it('summarizes value, mortgage balance and equity from the latest valuation', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/home/summary', headers: HOME });
    expect(res.statusCode).toBe(200);
    const s = HomeSummarySchema.parse(res.json());
    expect(s.valueSource).toBe('valuation');
    expect(s.valueCents).toBe(DEMO_HOME_VALUATION_CENTS);
    expect(s.mortgageCount).toBe(1);
    expect(s.mortgageBalanceCents).toBeGreaterThan(0);
    expect(s.equityCents).toBe(DEMO_HOME_VALUATION_CENTS - s.mortgageBalanceCents);
  });

  it('updates the same house on PUT rather than adding a second one, and audits it', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: '/api/v1/home/profile',
      headers: HOME,
      payload: { ...DEMO_HOME_ADDRESS, nickname: 'Birch Lane', purchasePriceCents: 60_000_000 },
    });
    expect(res.statusCode).toBe(200);
    const saved = HomeProfileSchema.parse(res.json());
    expect(saved.propertyId).toBe(original.propertyId);
    expect(saved.nickname).toBe('Birch Lane');
    expect(
      await prisma.property.count({ where: { accountId: homeAccountId, archivedAt: null } }),
    ).toBe(1);
    const audit = await prisma.auditLog.findFirst({
      where: {
        accountId: homeAccountId,
        action: 'home.profile_updated',
        entityId: saved.propertyId,
      },
    });
    expect(audit?.actor).toBe('user');
  });

  it('400s a profile without an address', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: '/api/v1/home/profile',
      headers: HOME,
      payload: { city: 'Montclair', state: 'NJ', zip: '07042' },
    });
    expect(res.statusCode).toBe(400);
  });
});

describe('Home assistant', () => {
  it('leaves the Rental-only tools out of the Home tool list, and keeps Rental whole', () => {
    const rental = anthropicToolDefs().map((t) => t.name);
    const home = anthropicToolDefs('home').map((t) => t.name);
    expect(rental).toEqual(anthropicToolDefs('rental').map((t) => t.name));
    for (const name of RENTAL_ONLY_TOOLS) {
      expect(rental).toContain(name);
      expect(home).not.toContain(name);
    }
    // Home swaps the Rental-only set for its own Home-only tools (Sprint 3).
    expect(home.length).toBe(rental.length - RENTAL_ONLY_TOOLS.size + HOME_ONLY_TOOLS.size);
  });

  it('tells the model a Home space is not a rental, without touching the cached block', () => {
    const base = {
      accountName: 'My Home',
      propertyCount: 1,
      unitCount: 0,
      todayIso: '2026-12-09',
      period: '2026-12',
    };
    const [rentalStatic, rentalVolatile] = buildSystemPrompt(base);
    const [homeStatic, homeVolatile] = buildSystemPrompt({ ...base, accountType: 'home' });
    expect(homeStatic!.text).toBe(rentalStatic!.text);
    expect(homeVolatile!.text).toContain('not a rental');
    expect(rentalVolatile!.text).not.toContain('not a rental');
  });
});

describe('household category suggestions', () => {
  async function nameOf(categoryId: string | undefined) {
    if (!categoryId) return null;
    return (await prisma.category.findUniqueOrThrow({ where: { id: categoryId } })).name;
  }

  it('maps household vendors onto the home category set', async () => {
    const cases: Array<[string, string]> = [
      ['NORTHSIDE HOME LOANS MORTGAGE PMT', 'Mortgage Payment'],
      ['PSE&G ELECTRIC', 'Utilities'],
      ['COMCAST XFINITY', 'Internet & Phone'],
      ['THE HOME DEPOT #123', 'Repairs & Maintenance'],
      ['GREEN LAWN CARE', 'Lawn & Garden'],
    ];
    for (const [description, expected] of cases) {
      const s = await suggestCategory(homeAccountId, { type: 'expense', description });
      expect(await nameOf(s?.categoryId)).toBe(expected);
      expect(s?.source).toBe('keyword');
    }
  });

  it('falls back to the household catch-alls', async () => {
    const expense = await suggestCategory(homeAccountId, {
      type: 'expense',
      description: 'ZZZ UNKNOWN',
    });
    expect(await nameOf(expense?.categoryId)).toBe('Other Home Expense');
    const income = await suggestCategory(homeAccountId, {
      type: 'income',
      description: 'VENMO FROM SAM',
    });
    expect(await nameOf(income?.categoryId)).toBe('Other Home Income');
  });
});
