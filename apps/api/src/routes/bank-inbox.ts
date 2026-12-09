// The "Which side?" inbox (docs/PLAN-MYHOME.md §5a): Shared-account bank rows
// the router had no signal for. Owner-only — unrouted rows may be personal —
// and reachable from either side; the service resolves the rental account.
import type { FastifyInstance } from 'fastify';
import { RouteBankInboxItemInputSchema } from '@hearth/shared';
import { requireOwner } from '../lib/authz';
import { parseBody } from '../plugins/zod-validation';
import * as transactionService from '../services/transaction.service';

export async function bankInboxRoutes(app: FastifyInstance): Promise<void> {
  app.get('/bank-inbox', { preHandler: requireOwner() }, async (req) =>
    transactionService.listBankInbox(req.accountId),
  );
  app.post<{ Params: { id: string } }>(
    '/bank-inbox/:id/route',
    { preHandler: requireOwner() },
    async (req) =>
      transactionService.routeBankInboxItem(
        req.accountId,
        req.params.id,
        parseBody(RouteBankInboxItemInputSchema, req.body).side,
      ),
  );
}
