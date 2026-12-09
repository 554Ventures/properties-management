// Home mode (docs/PLAN-MYHOME.md §3, §5): whether this account has a Home space
// yet, creating it on the first switch to Home, and the Home side's own house
// profile and dashboard summary. The space routes run on the Rental side — the
// client has no home space to address until this creates one.
import type { FastifyInstance } from 'fastify';
import { HomeProfileInputSchema } from '@hearth/shared';
import { requireMode, requireOwner, requirePermission } from '../lib/authz';
import { prisma } from '../lib/prisma';
import { parseBody } from '../plugins/zod-validation';
import * as homeService from '../services/home.service';
import * as homeSpaceService from '../services/home-space.service';

export async function homeRoutes(app: FastifyInstance): Promise<void> {
  const onRental = requireMode('rental');

  app.get('/home/space', { preHandler: onRental }, async (req) =>
    homeSpaceService.getHomeSpace(req.accountId),
  );

  // Owner-only: the home space is the owner's personal finances; members get
  // no access to it (PLAN-MYHOME §3). Idempotent — 201 when it was created by
  // this call, 200 when it already existed.
  app.post('/home/space', { preHandler: [onRental, requireOwner()] }, async (req, reply) => {
    const user = req.userId
      ? await prisma.user.findUniqueOrThrow({ where: { id: req.userId } })
      : null;
    const owner = user ? { supabaseUserId: user.supabaseUserId, email: user.email } : null;
    const result = await homeSpaceService.createHomeSpace(req.accountId, owner);
    return reply.code(result.created ? 201 : 200).send({ homeSpace: result.homeSpace });
  });

  // The Home side itself (PLAN-MYHOME §5). Home-mode only.
  const onHome = requireMode('home');

  app.get('/home/profile', { preHandler: onHome }, async (req) =>
    homeService.getProfile(req.accountId),
  );

  app.put('/home/profile', { preHandler: [onHome, requirePermission('properties')] }, async (req) =>
    homeService.saveProfile(req.accountId, parseBody(HomeProfileInputSchema, req.body)),
  );

  app.get('/home/summary', { preHandler: onHome }, async (req) =>
    homeService.getSummary(req.accountId),
  );
}
