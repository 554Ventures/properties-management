// Home mode (docs/PLAN-MYHOME.md §3): whether this account has a Home space
// yet, and creating it on the first switch to Home. Both run on the Rental
// side — the client has no home space to address until this creates one.
import type { FastifyInstance } from 'fastify';
import { requireMode, requireOwner } from '../lib/authz';
import { prisma } from '../lib/prisma';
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
}
