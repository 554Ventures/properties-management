// Bank routing (docs/PLAN-MYHOME.md §5a): one bank connection lives on the
// rental (parent) account, and each bank account under it gets a side
// (rental | home | shared). These helpers record what a sync saw, decide which
// account a synced transaction belongs to, and serve Settings → Bank.
import type { BankAccount, BankAccountList, BankAccountSide } from '@hearth/shared';
import type { BankAccountRoute as DbBankAccountRoute } from '@prisma/client';
import { NotFoundError } from '../lib/errors';
import { prisma } from '../lib/prisma';
import type { BankAccountSummary } from '../integrations/types';
import { writeAudit, type AuditActor } from './audit.service';

/** The rental account that owns the bank connection: the parent of a home space, else itself. */
export async function rentalAccountIdOf(accountId: string): Promise<string> {
  const account = await prisma.account.findUnique({
    where: { id: accountId },
    select: { parentAccountId: true },
  });
  return account?.parentAccountId ?? accountId;
}

/** A rental account's home space id, or null when it has none. */
export async function homeSpaceIdOf(rentalAccountId: string): Promise<string | null> {
  const space = await prisma.account.findUnique({
    where: { parentAccountId: rentalAccountId },
    select: { id: true },
  });
  return space?.id ?? null;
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
 * everything stays on the rental account (today's behavior). Otherwise an
 * earlier route for this externalId wins (a move or the first import); else the
 * bank account's side: 'home' → the home space; 'rental' and 'shared' → rental
 * (the shared-account router is a later sprint).
 */
export async function resolveImportTarget(
  rentalAccountId: string,
  homeSpaceId: string | null,
  integrationId: string | null,
  t: { externalId: string; bankAccountId: string | null },
): Promise<string> {
  if (!homeSpaceId) return rentalAccountId;

  const route = await prisma.bankImportRoute.findUnique({
    where: {
      parentAccountId_externalId: { parentAccountId: rentalAccountId, externalId: t.externalId },
    },
  });
  if (route) return route.routedToAccountId;

  if (integrationId && t.bankAccountId) {
    const acct = await prisma.bankAccountRoute.findUnique({
      where: { integrationId_bankAccountId: { integrationId, bankAccountId: t.bankAccountId } },
    });
    if (acct?.side === 'home') return homeSpaceId;
  }

  return rentalAccountId;
}

/** Upsert where a bank transaction went. No-op unless the rental account has a home space. */
export async function recordImportRoute(
  rentalAccountId: string,
  externalId: string,
  routedToAccountId: string,
  routedBy: 'rule' | 'user',
): Promise<void> {
  if (!(await homeSpaceIdOf(rentalAccountId))) return;

  await prisma.bankImportRoute.upsert({
    where: { parentAccountId_externalId: { parentAccountId: rentalAccountId, externalId } },
    create: { parentAccountId: rentalAccountId, externalId, routedToAccountId, routedBy },
    update: { routedToAccountId, routedBy },
  });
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
