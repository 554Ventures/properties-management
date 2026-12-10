import {
  ExchangePublicTokenInputSchema,
  IntegrationTypeSchema,
  NotificationPrefsSchema,
  RecordConsentInputSchema,
  StripeFcCompleteInputSchema,
  UpdateAccountSettingsInputSchema,
} from '@hearth/shared';
import type { FastifyInstance } from 'fastify';
import { requireMode, requireOwner } from '../lib/authz';
import { BadRequestError } from '../lib/errors';
import { prisma } from '../lib/prisma';
import { parseBody } from '../plugins/zod-validation';
import * as accountService from '../services/account.service';
import * as authService from '../services/auth.service';
import { writeAudit } from '../services/audit.service';
import * as homeSpaceService from '../services/home-space.service';
import * as integrationService from '../services/integration.service';
import * as notificationService from '../services/notification.service';

export async function settingsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/settings/account', async (req) => accountService.getSettings(req.accountId));

  // Account settings, deletion and team are owned by the Rental side; a Home
  // space mirrors its settings (home-space.service mirrorSettingsToHomeSpace).
  // Owner-only (CLAUDE.md authz conventions): these settings steer account-wide
  // money math — timezone moves every period boundary, graceDays/defaultLateFeeCents
  // change rent derivation, taxRatePct changes the set-aside.
  app.patch(
    '/settings/account',
    { preHandler: [requireMode('rental'), requireOwner()] },
    async (req) => {
      const input = parseBody(UpdateAccountSettingsInputSchema, req.body);
      const before = await prisma.account.findUniqueOrThrow({
        where: { id: req.accountId },
        select: { homeEnabled: true },
      });
      const account = await prisma.account.update({ where: { id: req.accountId }, data: input });
      if (input.homeEnabled !== undefined && input.homeEnabled !== before.homeEnabled) {
        await writeAudit(req.accountId, {
          action: input.homeEnabled ? 'account.home_enabled' : 'account.home_disabled',
          entityType: 'account',
          entityId: req.accountId,
          actor: 'user',
        });
      }
      // Keep the home space's copy in step (PLAN-MYHOME sprint 1 decision).
      await homeSpaceService.mirrorSettingsToHomeSpace(req.accountId);
      return accountService.toApiAccount(account);
    },
  );

  // Data erasure (docs/SECURITY_PRIVACY_AUDIT.md §B2): starts/cancels the
  // grace-window deletion request. The actual hard delete only ever runs
  // from the daily scheduler once the grace period elapses (accountService.
  // processScheduledDeletions) — this endpoint never deletes anything itself.
  app.post(
    '/settings/account/deletion',
    { preHandler: [requireMode('rental'), requireOwner()] },
    async (req, reply) => {
      const result = await accountService.requestDeletion(req.accountId);
      return reply.code(202).send(result);
    },
  );

  app.delete(
    '/settings/account/deletion',
    { preHandler: [requireMode('rental'), requireOwner()] },
    async (req, reply) => {
      await accountService.cancelDeletion(req.accountId);
      return reply.code(204).send();
    },
  );

  // Consent capture (docs/SECURITY_PRIVACY_AUDIT.md §B5): the frontend calls
  // this once, right after a successful Supabase signup, when the user has
  // checked the required Privacy Policy / ToS acceptance box. Per-identity
  // (User), not per-Account — only meaningful in Supabase mode, since demo
  // mode has no signup flow and no User row to attach it to.
  app.post('/settings/consent', async (req, reply) => {
    if (!req.userId) {
      throw new BadRequestError('Consent capture requires Supabase auth mode.');
    }
    const input = parseBody(RecordConsentInputSchema, req.body);
    const status = await authService.recordPolicyConsent(req.userId, input.policyVersion);
    return reply.code(201).send(status);
  });

  // Notification prefs are deliberately UNGUARDED (no requirePermission /
  // requireOwner): they're self-service — every member reads and writes only
  // their own row (req.userId scopes the write; null = demo mode's
  // account-level row), so there is nothing cross-member to protect.
  app.get('/settings/notifications', async (req) =>
    notificationService.getPrefs(req.accountId, req.userId),
  );

  app.put('/settings/notifications', async (req) => {
    const input = parseBody(NotificationPrefsSchema, req.body);
    return notificationService.updatePrefs(req.accountId, req.userId, input);
  });

  // Bank connections live on the Rental side and route rows to Home from there
  // (docs/PLAN-MYHOME.md §5a), so a Home-mode request never manages them.
  app.get('/integrations', { preHandler: requireMode('rental') }, async (req) =>
    integrationService.list(req.accountId),
  );

  app.post('/integrations/plaid/link-token', { preHandler: requireMode('rental') }, async (req) =>
    integrationService.createLinkToken(req.accountId),
  );

  app.post('/integrations/plaid/exchange', { preHandler: requireMode('rental') }, async (req) => {
    const input = parseBody(ExchangePublicTokenInputSchema, req.body);
    return integrationService.exchangePublicToken(req.accountId, input.publicToken);
  });

  // Stripe Financial Connections (bank import): session → Stripe.js modal on
  // the client → complete. Mirrors the Plaid link-token/exchange pair.
  app.post('/integrations/stripe_fc/session', { preHandler: requireMode('rental') }, async (req) =>
    integrationService.createStripeFcSession(req.accountId),
  );

  app.post(
    '/integrations/stripe_fc/complete',
    { preHandler: requireMode('rental') },
    async (req) => {
      const input = parseBody(StripeFcCompleteInputSchema, req.body);
      return integrationService.completeStripeFcSession(req.accountId, input.sessionId);
    },
  );

  app.post<{ Params: { type: string } }>(
    '/integrations/:type/connect',
    { preHandler: requireMode('rental') },
    async (req) => {
      const type = IntegrationTypeSchema.parse(req.params.type);
      return integrationService.connectMock(req.accountId, type);
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/integrations/:id',
    { preHandler: requireMode('rental') },
    async (req, reply) => {
      await integrationService.disconnect(req.accountId, req.params.id);
      return reply.code(204).send();
    },
  );
}
