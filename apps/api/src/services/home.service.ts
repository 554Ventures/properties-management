// The Home side's own reads and writes (docs/PLAN-MYHOME.md §5): the house
// profile and the dashboard summary. Every function runs on a home space's
// accountId; the routes guard that with requireMode('home').
import type { HomeProfile, HomeProfileInput, HomeProfileStatus, HomeSummary } from '@hearth/shared';
import type { Property as DbProperty } from '@prisma/client';
import { isoOrNull } from '../lib/dates';
import { prisma } from '../lib/prisma';
import { writeAudit, type AuditActor } from './audit.service';
import * as mortgageService from './mortgage.service';
import * as valuationService from './valuation.service';

/** A home space holds at most one non-archived Property: the house itself. */
export function toApiHomeProfile(p: DbProperty): HomeProfile {
  return {
    propertyId: p.id,
    nickname: p.nickname,
    addressLine1: p.addressLine1,
    city: p.city,
    state: p.state,
    zip: p.zip,
    purchaseDate: isoOrNull(p.acquisitionDate),
    purchasePriceCents: p.acquisitionCostCents,
  };
}

/** The house the owner lives in — the oldest non-archived Property on the account. */
async function findHomeProperty(accountId: string): Promise<DbProperty | null> {
  return prisma.property.findFirst({
    where: { accountId, archivedAt: null },
    orderBy: { createdAt: 'asc' },
  });
}

/** GET /home/profile — null until the owner has entered their house. */
export async function getProfile(accountId: string): Promise<HomeProfileStatus> {
  const p = await findHomeProperty(accountId);
  return { profile: p ? toApiHomeProfile(p) : null };
}

/** PUT /home/profile — the house itself. Creates it on first save. */
export async function saveProfile(
  accountId: string,
  input: HomeProfileInput,
  actor: AuditActor = 'user',
): Promise<HomeProfile> {
  const data = {
    nickname: input.nickname ?? null,
    addressLine1: input.addressLine1,
    city: input.city,
    state: input.state,
    zip: input.zip,
    acquisitionDate: input.purchaseDate ? new Date(input.purchaseDate) : null,
    acquisitionCostCents: input.purchasePriceCents ?? null,
  };

  const existing = await findHomeProperty(accountId);
  const row = existing
    ? await prisma.property.update({ where: { id: existing.id }, data })
    : await prisma.property.create({ data: { accountId, ...data } });

  await writeAudit(accountId, {
    action: existing ? 'home.profile_updated' : 'home.profile_created',
    entityType: 'property',
    entityId: row.id,
    actor,
  });
  return toApiHomeProfile(row);
}

/** GET /home/summary — the Home dashboard's headline numbers. */
export async function getSummary(accountId: string): Promise<HomeSummary> {
  const pendingReviewCount = await prisma.transaction.count({
    where: { accountId, status: 'pending_review' },
  });

  const p = await findHomeProperty(accountId);
  if (!p) {
    return {
      profile: null,
      valueCents: null,
      valueAsOf: null,
      valueSource: null,
      mortgageBalanceCents: 0,
      mortgageCount: 0,
      equityCents: null,
      pendingReviewCount,
    };
  }

  const mortgages = (await mortgageService.listForProperty(accountId, p.id)).filter(
    (m) => m.archivedAt === null,
  );
  const mortgageBalanceCents = mortgages.reduce((sum, m) => sum + m.currentBalanceCents, 0);

  const valuation = await valuationService.latestForProperty(accountId, p.id);
  let valueCents: number | null = null;
  let valueAsOf: string | null = null;
  let valueSource: HomeSummary['valueSource'] = null;

  if (valuation) {
    valueCents = valuation.valueCents;
    valueAsOf = valuation.asOfDate;
    valueSource = 'valuation';
  } else if (p.acquisitionCostCents !== null) {
    valueCents = p.acquisitionCostCents;
    valueAsOf = isoOrNull(p.acquisitionDate);
    valueSource = 'purchase_price';
  }

  return {
    profile: toApiHomeProfile(p),
    valueCents,
    valueAsOf,
    valueSource,
    mortgageBalanceCents,
    mortgageCount: mortgages.length,
    equityCents: valueCents === null ? null : valueCents - mortgageBalanceCents,
    pendingReviewCount,
  };
}
