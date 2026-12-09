// Settings → Bank (docs/PLAN-MYHOME.md §5a): the bank accounts under the owner's
// bank connections, and the side each one imports to. Owner-only, and reachable
// from either side — the connection lives on the rental account, so the service
// resolves the owner's rental account itself.
import type { FastifyInstance } from 'fastify';
import { UpdateBankAccountSideInputSchema } from '@hearth/shared';
import { requireOwner } from '../lib/authz';
import { parseBody } from '../plugins/zod-validation';
import * as bankRouting from '../services/bank-routing.service';

export async function bankAccountsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/bank-accounts', { preHandler: requireOwner() }, async (req) =>
    bankRouting.listBankAccounts(req.accountId),
  );

  app.put<{ Params: { id: string } }>(
    '/bank-accounts/:id',
    { preHandler: requireOwner() },
    async (req) =>
      bankRouting.setBankAccountSide(
        req.accountId,
        req.params.id,
        parseBody(UpdateBankAccountSideInputSchema, req.body).side,
      ),
  );
}
