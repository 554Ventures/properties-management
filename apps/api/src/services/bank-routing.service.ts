// Bank routing (docs/PLAN-MYHOME.md §5a): one bank connection lives on the
// rental (parent) account, and each bank account under it gets a side
// (rental | home | shared). These helpers record what a sync saw, decide which
// account a synced transaction belongs to, and serve Settings → Bank.
import type {
  BankAccount,
  BankAccountList,
  BankAccountSide,
  BankRouteReason,
} from '@hearth/shared';
import type { BankAccountRoute as DbBankAccountRoute } from '@prisma/client';
import { calendarDaysBetween } from '../lib/dates';
import { NotFoundError } from '../lib/errors';
import { isUniqueConstraintError } from '../lib/prisma-errors';
import { prisma } from '../lib/prisma';
import {
  occurrenceOnOrAfter,
  occurrenceOnOrBefore,
  type RecurrenceCadence,
} from '../lib/recurrence';
import type { BankAccountSummary, PlaidBankTransaction } from '../integrations/types';
import { writeAudit, type AuditActor } from './audit.service';
import { matchTenantName, nameTokens } from './name-match';
import { findRentMatchCandidates, pickRentMatch, RENT_MATCH_WINDOW_DAYS } from './rent.service';
import { categoryMemoryKey } from './vendor';

/** Where a synced row goes: a bank account under the rental, or the inbox. */
export type ImportTarget =
  | { kind: 'account'; accountId: string; reason: BankRouteReason | null }
  | { kind: 'inbox' };

/** A transaction this close to a mortgage template's occurrence is that template's. */
const MORTGAGE_MATCH_WINDOW_DAYS = 5;

/** The rental account that owns the bank connection: the parent of a home space, else itself. */
export async function rentalAccountIdOf(accountId: string): Promise<string> {
  const account = await prisma.account.findUnique({
    where: { id: accountId },
    select: { parentAccountId: true },
  });
  return account?.parentAccountId ?? accountId;
}

/** A rental account's home space id, or null when it has none or Home is turned off. */
export async function homeSpaceIdOf(rentalAccountId: string): Promise<string | null> {
  const space = await prisma.account.findUnique({
    where: { parentAccountId: rentalAccountId },
    select: { id: true, parentAccount: { select: { homeEnabled: true } } },
  });
  return space?.parentAccount?.homeEnabled ? space.id : null;
}

/**
 * Record the bank accounts a sync saw. New rows default to side 'rental' (so
 * nothing changes until the owner picks); existing rows get name/mask refreshed
 * and keep their side.
 */
export async function recordSeenBankAccounts(
  integrationId: string,
  accounts: BankAccountSummary[],
): Promise<void> {
  for (const a of accounts) {
    await prisma.bankAccountRoute.upsert({
      where: { integrationId_bankAccountId: { integrationId, bankAccountId: a.id } },
      create: { integrationId, bankAccountId: a.id, name: a.name, mask: a.mask },
      update: { name: a.name, mask: a.mask },
    });
  }
}

/**
 * Which account a synced bank transaction belongs to. Without a home space
 * everything stays on the rental account. Otherwise an earlier route for this
 * externalId wins (a move or the first import); else the bank account's side:
 * 'home' → the home space, 'rental' → rental, 'shared' → the row is routed on
 * its own (see routeSharedRow).
 */
export async function resolveImportTarget(
  rentalAccountId: string,
  homeSpaceId: string | null,
  integrationId: string | null,
  t: PlaidBankTransaction,
): Promise<ImportTarget> {
  if (!homeSpaceId) return { kind: 'account', accountId: rentalAccountId, reason: null };

  const route = await prisma.bankImportRoute.findUnique({
    where: {
      parentAccountId_externalId: { parentAccountId: rentalAccountId, externalId: t.externalId },
    },
  });
  if (route) return { kind: 'account', accountId: route.routedToAccountId, reason: null };

  if (integrationId && t.bankAccountId) {
    const acct = await prisma.bankAccountRoute.findUnique({
      where: { integrationId_bankAccountId: { integrationId, bankAccountId: t.bankAccountId } },
    });
    if (acct?.side === 'home') return { kind: 'account', accountId: homeSpaceId, reason: null };
    if (acct?.side === 'shared') return routeSharedRow(rentalAccountId, homeSpaceId, t);
  }

  return { kind: 'account', accountId: rentalAccountId, reason: null };
}

/**
 * A 'shared' bank account has no side of its own, so each row is routed on its
 * own: first the signals that name an account (a mortgage template, a rent
 * payment), then what the owner has taught us, then the property hint. Rows no
 * signal claims go to the inbox.
 */
async function routeSharedRow(
  rentalAccountId: string,
  homeSpaceId: string,
  t: PlaidBankTransaction,
): Promise<ImportTarget> {
  if (t.type === 'expense') {
    const [only, ...rest] = await mortgageSideAccounts(rentalAccountId, homeSpaceId, t);
    if (only && rest.length === 0) {
      return { kind: 'account', accountId: only, reason: 'mortgage' };
    }
  }

  if (t.type === 'income') {
    const window = RENT_MATCH_WINDOW_DAYS * 86_400_000;
    const candidates = await findRentMatchCandidates(rentalAccountId, {
      from: new Date(t.date.getTime() - window),
      to: new Date(t.date.getTime() + window),
    });
    if (pickRentMatch(t, candidates)) {
      return { kind: 'account', accountId: rentalAccountId, reason: 'rent' };
    }

    const tenants = await prisma.tenant.findMany({
      where: { accountId: rentalAccountId, archivedAt: null },
      select: { fullName: true },
    });
    if (matchTenantName(tenants.map((x) => x.fullName), `${t.description} ${t.vendor ?? ''}`)) {
      return { kind: 'account', accountId: rentalAccountId, reason: 'rent' };
    }
  }

  const key = categoryMemoryKey(t.vendor, t.description);
  if (key) {
    const memory = await prisma.vendorRouteMemory.findUnique({
      where: { parentAccountId_vendorKey: { parentAccountId: rentalAccountId, vendorKey: key } },
    });
    if (memory) {
      return {
        kind: 'account',
        accountId: memory.side === 'home' ? homeSpaceId : rentalAccountId,
        reason: 'memory',
      };
    }
  }

  const properties = await prisma.property.findMany({
    where: { accountId: rentalAccountId, archivedAt: null },
    select: { nickname: true, addressLine1: true },
  });
  if (properties.some((p) => descriptorNamesProperty(p, `${t.description} ${t.vendor ?? ''}`))) {
    return { kind: 'account', accountId: rentalAccountId, reason: 'property' };
  }

  return { kind: 'inbox' };
}

/**
 * Accounts (rental and/or home) whose mortgage templates match this row: templates
 * with the same amount and an occurrence within the window of the transaction.
 */
async function mortgageSideAccounts(
  rentalAccountId: string,
  homeSpaceId: string,
  t: PlaidBankTransaction,
): Promise<string[]> {
  const templates = await prisma.recurringTemplate.findMany({
    where: {
      accountId: { in: [rentalAccountId, homeSpaceId] },
      mortgageId: { not: null },
      archivedAt: null,
      type: 'expense',
      amountCents: t.amountCents,
    },
    select: { accountId: true, cadence: true, anchorDate: true },
  });

  const hits = new Set<string>();
  for (const tpl of templates) {
    const cadence = tpl.cadence as RecurrenceCadence;
    const days = [
      occurrenceOnOrBefore(tpl.anchorDate, cadence, t.date, 'UTC'),
      occurrenceOnOrAfter(tpl.anchorDate, cadence, t.date, 'UTC'),
    ]
      .filter((d): d is string => d !== null)
      .map((d) => Math.abs(calendarDaysBetween(new Date(`${d}T00:00:00.000Z`), t.date)));
    if (days.length && Math.min(...days) <= MORTGAGE_MATCH_WINDOW_DAYS) hits.add(tpl.accountId);
  }
  return [...hits];
}

/**
 * Does a transaction's descriptor name a property? A contiguous run of the
 * nickname's tokens (when the nickname has a token of 4+ letters) or of the first
 * two address tokens (when the first is the street number, so "412 Maple Ave"
 * needs "412 maple" adjacent).
 */
export function descriptorNamesProperty(
  property: { nickname: string | null; addressLine1: string },
  descriptorText: string,
): boolean {
  const tokens = nameTokens(descriptorText);
  const nickname = property.nickname ? nameTokens(property.nickname) : [];
  if (nickname.some((tok) => tok.length >= 4) && containsRun(tokens, nickname)) return true;

  const [number, street] = nameTokens(property.addressLine1);
  return !!number && !!street && /^\d+$/.test(number) && containsRun(tokens, [number, street]);
}

function containsRun(haystack: string[], needle: string[]): boolean {
  if (needle.length === 0 || needle.length > haystack.length) return false;
  for (let i = 0; i + needle.length <= haystack.length; i += 1) {
    if (needle.every((tok, j) => haystack[i + j] === tok)) return true;
  }
  return false;
}

/** Upsert where a bank transaction went. No-op unless the rental account has a home space. */
export async function recordImportRoute(
  rentalAccountId: string,
  externalId: string,
  routedToAccountId: string,
  routedBy: 'rule' | 'user',
  reason: BankRouteReason | null = null,
): Promise<void> {
  if (!(await homeSpaceIdOf(rentalAccountId))) return;

  await prisma.bankImportRoute.upsert({
    where: { parentAccountId_externalId: { parentAccountId: rentalAccountId, externalId } },
    create: { parentAccountId: rentalAccountId, externalId, routedToAccountId, routedBy, reason },
    update: { routedToAccountId, routedBy, reason },
  });
}

/**
 * Remember which side a vendor's transactions went to, so the next sync routes
 * them without asking. A side change resets the count: the owner re-picked.
 */
export async function learnVendorRoute(
  rentalAccountId: string,
  row: { vendor: string | null; description: string },
  side: 'rental' | 'home',
): Promise<void> {
  const key = categoryMemoryKey(row.vendor, row.description);
  if (!key) return;

  const existing = await prisma.vendorRouteMemory.findUnique({
    where: { parentAccountId_vendorKey: { parentAccountId: rentalAccountId, vendorKey: key } },
  });
  if (existing) {
    await prisma.vendorRouteMemory.update({
      where: { id: existing.id },
      data: existing.side === side ? { hitCount: { increment: 1 } } : { side, hitCount: 1 },
    });
    return;
  }

  try {
    await prisma.vendorRouteMemory.create({
      data: { parentAccountId: rentalAccountId, vendorKey: key, side, hitCount: 1 },
    });
  } catch (err) {
    if (!isUniqueConstraintError(err)) throw err;
  }
}

function toApiBankAccount(r: DbBankAccountRoute): BankAccount {
  return {
    id: r.id,
    integrationId: r.integrationId,
    bankAccountId: r.bankAccountId,
    name: r.name,
    mask: r.mask,
    side: r.side === 'home' || r.side === 'shared' ? r.side : 'rental',
  };
}

/** Settings → Bank: every account under the owner's bank connections. Same list from either side. */
export async function listBankAccounts(accountId: string): Promise<BankAccountList> {
  const rental = await rentalAccountIdOf(accountId);
  const rows = await prisma.bankAccountRoute.findMany({
    where: { integration: { accountId: rental } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  return {
    bankAccounts: rows.map(toApiBankAccount),
    homeSpaceExists: (await homeSpaceIdOf(rental)) !== null,
  };
}

/** Change one bank account's side. Applies to new imports only; history is not re-routed. */
export async function setBankAccountSide(
  accountId: string,
  bankAccountRouteId: string,
  side: BankAccountSide,
  actor: AuditActor = 'user',
): Promise<BankAccount> {
  const rental = await rentalAccountIdOf(accountId);
  const row = await prisma.bankAccountRoute.findFirst({
    where: { id: bankAccountRouteId, integration: { accountId: rental } },
  });
  if (!row) throw new NotFoundError('bank account', bankAccountRouteId);

  const updated = await prisma.bankAccountRoute.update({
    where: { id: row.id },
    data: { side },
  });

  await writeAudit(rental, {
    actor,
    action: 'bank_account.side_changed',
    entityType: 'bank_account',
    entityId: row.id,
    detail: { from: row.side, to: side },
  });

  return toApiBankAccount(updated);
}
