// Home mode (docs/PLAN-MYHOME.md): the linked Home space of an account.
import { z } from 'zod';

export const HomeSpaceSchema = z.object({
  /** The home space's own Account id. */
  id: z.string(),
  /** The rental account it belongs to. */
  parentAccountId: z.string(),
  name: z.string(),
  createdAt: z.string().datetime(),
});
export type HomeSpace = z.infer<typeof HomeSpaceSchema>;

/** GET /home/space — null when the account hasn't set up its home yet. */
export const HomeSpaceStatusSchema = z.object({
  homeSpace: HomeSpaceSchema.nullable(),
});
export type HomeSpaceStatus = z.infer<typeof HomeSpaceStatusSchema>;
