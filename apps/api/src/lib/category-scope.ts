// Which categories an account can see (docs/PLAN-MYHOME.md §2). A rental
// account sees the system Schedule E set plus its own; a home space sees only
// its own rows — the household set it got at creation plus any it added —
// never the Schedule E set. Every category lookup scoped to an account goes
// through categoryScope so the two sides can't drift.
import type { AccountType } from '@hearth/shared';
import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';

// Account.type is fixed at creation, so a process-lifetime cache can't go
// stale; an id that no longer exists simply never gets asked about again.
const typeById = new Map<string, AccountType>();

export async function accountTypeOf(accountId: string): Promise<AccountType> {
  const cached = typeById.get(accountId);
  if (cached) return cached;
  const row = await prisma.account.findUnique({ where: { id: accountId }, select: { type: true } });
  // A missing account resolves as rental: the caller's own query then scopes
  // to an account with no rows, exactly as it did before account types.
  const type: AccountType = row?.type === 'home' ? 'home' : 'rental';
  if (row) typeById.set(accountId, type);
  return type;
}

/** Spread into a `prisma.category` where clause. */
export async function categoryScope(accountId: string): Promise<Prisma.CategoryWhereInput> {
  return (await accountTypeOf(accountId)) === 'home'
    ? { accountId }
    : { OR: [{ isSystem: true }, { accountId }] };
}
