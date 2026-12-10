// Home space lifecycle (docs/PLAN-MYHOME.md §2–§3). A home space is a second
// Account linked to a rental account by `parentAccountId`: the house the
// owner lives in, isolated from the landlord books by the account boundary
// every service already respects.
import type { HomeSpace, HomeSpaceStatus } from '@hearth/shared';
import { Prisma } from '@prisma/client';
import { iso } from '../lib/dates';
import { BadRequestError, HttpError } from '../lib/errors';
import { prisma } from '../lib/prisma';
import { writeAudit, type AuditActor } from './audit.service';
import {
  HOME_CATEGORIES,
  HOME_SPACE_DEFAULT_NAME,
  homeSpaceEmail,
} from '../../prisma/seed-constants';

/** A home space row is an Account whose `parentAccountId` is its rental parent. */
export function toApiHomeSpace(a: {
  id: string;
  parentAccountId: string | null;
  name: string;
  createdAt: Date;
}): HomeSpace {
  if (!a.parentAccountId) throw new Error('not a home space');
  return {
    id: a.id,
    parentAccountId: a.parentAccountId,
    name: a.name,
    createdAt: iso(a.createdAt),
  };
}

/** GET /home/space — the rental account's linked home space, if it has one. */
export async function getHomeSpace(accountId: string): Promise<HomeSpaceStatus> {
  const row = await prisma.account.findUnique({ where: { parentAccountId: accountId } });
  return { homeSpace: row ? toApiHomeSpace(row) : null };
}

export interface HomeSpaceOwner {
  supabaseUserId: string;
  email: string;
}

/**
 * Creates the home space Account (plus its household category set and, when a
 * Supabase identity is supplied, its owner User row) and links it to the
 * rental account. Idempotent: an account that already has a home space is
 * returned as-is with `created: false`.
 */
export async function createHomeSpace(
  accountId: string,
  owner: HomeSpaceOwner | null,
  actor: AuditActor = 'user',
): Promise<{ homeSpace: HomeSpace; created: boolean }> {
  const parent = await prisma.account.findUniqueOrThrow({ where: { id: accountId } });
  if (parent.type !== 'rental') {
    throw new BadRequestError('A Home space can only be added to a rental account.');
  }
  if (!parent.homeEnabled) {
    throw new HttpError(403, 'home_disabled', HOME_DISABLED_MESSAGE);
  }

  const existing = await getHomeSpace(accountId);
  if (existing.homeSpace) return { homeSpace: existing.homeSpace, created: false };

  let home;
  try {
    home = await prisma.$transaction(async (tx) => {
      const created = await tx.account.create({
        data: {
          name: HOME_SPACE_DEFAULT_NAME,
          email: homeSpaceEmail(accountId),
          type: 'home',
          parentAccountId: accountId,
          timezone: parent.timezone,
          taxRatePct: parent.taxRatePct,
          taxYearStartMonth: parent.taxYearStartMonth,
          notificationPrefsJson: parent.notificationPrefsJson,
        },
      });
      await tx.category.createMany({
        data: HOME_CATEGORIES.map((c) => ({
          accountId: created.id,
          name: c.name,
          type: c.type,
          irsScheduleELine: null,
          isSystem: false,
        })),
      });
      if (owner) {
        await tx.user.create({
          data: {
            accountId: created.id,
            supabaseUserId: owner.supabaseUserId,
            email: owner.email,
            role: 'owner',
          },
        });
      }
      return created;
    });
  } catch (err) {
    // A concurrent request created it first (unique parentAccountId): re-read
    // rather than failing the caller.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      const raced = await getHomeSpace(accountId);
      if (raced.homeSpace) return { homeSpace: raced.homeSpace, created: false };
    }
    throw err;
  }

  await writeAudit(accountId, {
    action: 'home_space.created',
    entityType: 'account',
    entityId: home.id,
    actor,
  });
  return { homeSpace: toApiHomeSpace(home), created: true };
}

/**
 * Settings are owned by the rental account; its home space keeps a copy so every
 * service that reads `account.timezone` etc. works unchanged inside the home
 * space (sprint 1 decision).
 */
export async function mirrorSettingsToHomeSpace(accountId: string): Promise<void> {
  const parent = await prisma.account.findUniqueOrThrow({
    where: { id: accountId },
    select: { timezone: true, taxRatePct: true, taxYearStartMonth: true },
  });
  await prisma.account.updateMany({
    where: { parentAccountId: accountId },
    data: {
      timezone: parent.timezone,
      taxRatePct: parent.taxRatePct,
      taxYearStartMonth: parent.taxYearStartMonth,
    },
  });
}

/** Whether a rental account has the Home side turned on (Account.homeEnabled,
 *  opt-in). Off keeps the home space and its data; every Home surface is
 *  hidden and refused until it's turned back on. */
export async function isHomeEnabled(rentalAccountId: string): Promise<boolean> {
  const row = await prisma.account.findUnique({
    where: { id: rentalAccountId },
    select: { homeEnabled: true },
  });
  return row?.homeEnabled ?? false;
}

export const HOME_DISABLED_MESSAGE = 'The Home side is turned off for this account.';

/** Throws 403 home_disabled unless the home space's rental parent has Home on.
 *  Called on every Home-mode request (plugins/auth.ts) — never cached, so
 *  turning Home off takes effect on the next request. */
export async function assertHomeSpaceEnabled(homeAccountId: string): Promise<void> {
  const home = await prisma.account.findUnique({
    where: { id: homeAccountId },
    select: { parentAccount: { select: { homeEnabled: true } } },
  });
  if (!home?.parentAccount?.homeEnabled) {
    throw new HttpError(403, 'home_disabled', HOME_DISABLED_MESSAGE);
  }
}
