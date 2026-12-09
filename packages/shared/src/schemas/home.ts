// Home mode (docs/PLAN-MYHOME.md): the linked Home space of an account.
import { z } from 'zod';
import { TransactionTypeSchema } from '../enums';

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

/** PUT /home/profile — the house itself. Creates it on first save. */
export const HomeProfileInputSchema = z.object({
  nickname: z.string().max(80).optional(),
  addressLine1: z.string().min(1),
  city: z.string().min(1),
  state: z.string().min(1),
  zip: z.string().min(1),
  /** When you bought it — the start of the cost basis. */
  purchaseDate: z.string().datetime().optional(),
  purchasePriceCents: z.number().int().min(0).optional(),
});
export type HomeProfileInput = z.infer<typeof HomeProfileInputSchema>;

export const HomeProfileSchema = z.object({
  propertyId: z.string(),
  nickname: z.string().nullable(),
  addressLine1: z.string(),
  city: z.string(),
  state: z.string(),
  zip: z.string(),
  purchaseDate: z.string().datetime().nullable(),
  purchasePriceCents: z.number().int().nullable(),
});
export type HomeProfile = z.infer<typeof HomeProfileSchema>;

/** GET /home/profile — null until the owner has entered their house. */
export const HomeProfileStatusSchema = z.object({ profile: HomeProfileSchema.nullable() });
export type HomeProfileStatus = z.infer<typeof HomeProfileStatusSchema>;

/** Where the value behind equity came from: the latest owner-entered
 *  valuation, else the purchase price, else nothing to go on. */
export const HomeValueSourceSchema = z.enum(['valuation', 'purchase_price']);
export type HomeValueSource = z.infer<typeof HomeValueSourceSchema>;

/** GET /home/summary — the Home dashboard's headline numbers. */
export const HomeSummarySchema = z.object({
  profile: HomeProfileSchema.nullable(),
  valueCents: z.number().int().nullable(),
  valueAsOf: z.string().datetime().nullable(),
  valueSource: HomeValueSourceSchema.nullable(),
  /** Sum of the derived current balance of every non-archived mortgage. */
  mortgageBalanceCents: z.number().int(),
  mortgageCount: z.number().int(),
  /** value − mortgage balance; null when there's no value to go on. */
  equityCents: z.number().int().nullable(),
  /** Transactions waiting in this home space's review queue. */
  pendingReviewCount: z.number().int(),
});
export type HomeSummary = z.infer<typeof HomeSummarySchema>;

// ── Bank routing (PLAN-MYHOME §5a) ───────────────────────────────────────────

/** Which side a bank account's imports land on. Default 'rental'. */
export const BankAccountSideSchema = z.enum(['rental', 'home', 'shared']);
export type BankAccountSide = z.infer<typeof BankAccountSideSchema>;

/** One account under a bank connection (Checking ••1234, Visa ••9876). */
export const BankAccountSchema = z.object({
  id: z.string(),
  integrationId: z.string(),
  /** Provider's account id (Plaid account_id / Stripe fca_…). */
  bankAccountId: z.string(),
  name: z.string(),
  mask: z.string().nullable(),
  side: BankAccountSideSchema,
});
export type BankAccount = z.infer<typeof BankAccountSchema>;

/** GET /bank-accounts (owner-only; same list from either side). */
export const BankAccountListSchema = z.object({
  bankAccounts: z.array(BankAccountSchema),
  /** False until a home space exists — the side picker is hidden then. */
  homeSpaceExists: z.boolean(),
});
export type BankAccountList = z.infer<typeof BankAccountListSchema>;

/** PUT /bank-accounts/:id — applies to new imports only. */
export const UpdateBankAccountSideInputSchema = z.object({ side: BankAccountSideSchema });
export type UpdateBankAccountSideInput = z.infer<typeof UpdateBankAccountSideInputSchema>;

/** POST /transactions/:id/move — move a misrouted row to the other side. */
export const MoveTransactionResponseSchema = z.object({
  transactionId: z.string(),
  /** 'rental' | 'home' — where the row is now. */
  movedTo: z.enum(['rental', 'home']),
});
export type MoveTransactionResponse = z.infer<typeof MoveTransactionResponseSchema>;

// ── Shared-account routing + "Which side?" inbox (PLAN-MYHOME §5a step 3) ────

/**
 * Why the shared-account router sent a row where it did. Present only on rows
 * a rule routed from a Shared bank account; drives the "Routed to Home —
 * wrong side?" chip.
 */
export const BankRouteReasonSchema = z.enum(['mortgage', 'rent', 'memory', 'property']);
export type BankRouteReason = z.infer<typeof BankRouteReasonSchema>;

/** One Shared-account bank row the router had no signal for. Not yet a transaction on either side. */
export const BankInboxItemSchema = z.object({
  id: z.string(),
  date: z.string().datetime(),
  amountCents: z.number().int().positive(),
  type: TransactionTypeSchema,
  description: z.string(),
  vendor: z.string().nullable(),
  /** The bank account it came from ("Checking"), null when unknown. */
  bankAccountName: z.string().nullable(),
  bankAccountMask: z.string().nullable(),
});
export type BankInboxItem = z.infer<typeof BankInboxItemSchema>;

/** GET /bank-inbox (owner-only; same list from either side, newest first). */
export const BankInboxResponseSchema = z.object({
  items: z.array(BankInboxItemSchema),
  total: z.number().int().nonnegative(),
});
export type BankInboxResponse = z.infer<typeof BankInboxResponseSchema>;

/** POST /bank-inbox/:id/route — the owner picks the side. Split is Phase 2. */
export const RouteBankInboxItemInputSchema = z.object({ side: z.enum(['rental', 'home']) });
export type RouteBankInboxItemInput = z.infer<typeof RouteBankInboxItemInputSchema>;

export const RouteBankInboxItemResponseSchema = z.object({
  /** The new pending_review transaction on the chosen side. */
  transactionId: z.string(),
  routedTo: z.enum(['rental', 'home']),
});
export type RouteBankInboxItemResponse = z.infer<typeof RouteBankInboxItemResponseSchema>;
