import { z } from 'zod';
import {
  TransactionClassificationSchema,
  TransactionSourceSchema,
  TransactionStatusSchema,
  TransactionTypeSchema,
} from '../enums';
import { BankRouteReasonSchema } from './home';
import { PeriodSchema } from './rent';

// One category slice of a transaction split across multiple categories. The
// parent row keeps the single money figure (`amountCents`); the splits say how
// it breaks down and always sum to it exactly. A split row carries
// `categoryId: null` on the parent — the splits ARE its categorization.
export const TransactionSplitSchema = z.object({
  id: z.string(),
  categoryId: z.string(),
  amountCents: z.number().int().positive(),
});

export const TransactionSchema = z.object({
  id: z.string(),
  accountId: z.string(),
  propertyId: z.string().nullable(),
  unitId: z.string().nullable(),
  categoryId: z.string().nullable(),
  date: z.string().datetime(),
  amountCents: z.number().int().positive(), // always positive; sign comes from `type`
  type: TransactionTypeSchema,
  description: z.string(),
  vendor: z.string().nullable(),
  source: TransactionSourceSchema,
  status: TransactionStatusSchema,
  classification: TransactionClassificationSchema.nullable(), // null = ordinary income/expense
  aiSuggestedCategoryId: z.string().nullable(),
  aiConfidence: z.number().min(0).max(1).nullable(),
  receiptUrl: z.string().nullable(),
  // Mortgage payment breakdown (PLAN-REAL-EQUITY §3). A mortgage payment is
  // ONE row per bank debit — the bank delivers one debit, and both the
  // externalId uniqueness and the duplicate fingerprint assume 1:1. The
  // principal portion is carved out of every money aggregate in `lib/pnl.ts`
  // (it repays a liability, it is not an expense) and decrements the linked
  // mortgage's derived balance; the remainder is categorized normally, either
  // on the row or across splits.
  mortgageId: z.string().nullable().optional(),
  principalCents: z.number().int().nonnegative().nullable().optional(),
  // Provenance for a row the scheduler drafted from a RecurringTemplate: it
  // drives the "Auto-drafted" badge and lets the duplicate check know one side
  // of a pair is an expectation rather than something the bank observed.
  recurringTemplateId: z.string().nullable().optional(),
  // The maintenance seam (PRD §5.10). Many rows may point at one work order — a
  // real job is a deposit, a final invoice, and a hardware-store run. Purely
  // attribution: unlike a rent link it flips no state on the other side, so
  // this row carries **no** extra edit/delete guards. The work order's cost
  // just recomputes.
  workOrderId: z.string().nullable().optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  // True when this row backs a rent deposit (or legacy RentPayment link) —
  // the ledger shows an "applied to rent" marker and explains why amount/
  // date/type edits and deletion are restricted. Populated by GET
  // /transactions only; optional so other producers stay unchanged.
  rentLinked: z.boolean().optional(),
  // Number of documents attached to this transaction (exact
  // entityType='transaction' matches — derived context never counts in
  // reverse). Populated by GET /transactions only; omitted when zero so
  // other producers stay unchanged.
  documentCount: z.number().int().positive().optional(),
  // Multi-category split lines, always present on API responses (empty array
  // when the row isn't split). Optional in the contract only so consumers that
  // predate splits keep type-checking; every backend producer populates it.
  splits: z.array(TransactionSplitSchema).optional(),
  // Home mode (PLAN-MYHOME §5a): set when the shared-account router placed this
  // bank row on its side by a rule, so the review queue can offer "Routed to
  // Home — wrong side?". Populated by GET /transactions/review only; null or
  // absent everywhere else, and cleared once the owner moves the row.
  sharedRouteReason: BankRouteReasonSchema.nullable().optional(),
});

// POST /transactions — if categoryId is omitted the response carries
// aiSuggestedCategoryId + aiConfidence for the "AI guess" chip; save is
// always explicit.
export const CreateTransactionInputSchema = z.object({
  date: z.string().datetime(),
  amountCents: z.number().int().positive(),
  type: TransactionTypeSchema,
  description: z.string().min(1),
  propertyId: z.string().optional(),
  unitId: z.string().optional(),
  categoryId: z.string().optional(),
  vendor: z.string().optional(),
  receiptUrl: z.string().optional(),
  classification: TransactionClassificationSchema.optional(),
  // Mortgage payment breakdown. `principalCents` requires `mortgageId`, an
  // expense row, and `0 <= principalCents <= amountCents`; it is mutually
  // exclusive with `classification` and with a rent link. Enforced in
  // transaction.service so no adapter can bypass it.
  mortgageId: z.string().optional(),
  principalCents: z.number().int().nonnegative().optional(),
  // Linking at create time inherits the work order's property/unit onto this
  // row (blanks only — a value the caller set always wins), the same stamp
  // `confirmWithRentLink` applies from a lease. That inheritance is what makes
  // per-unit maintenance cost arrive as a by-product rather than a nag.
  workOrderId: z.string().optional(),
});

// PATCH /transactions/:id — `classification: null` clears back to ordinary.
// `splits` replaces the row's split lines wholesale (they must sum to the
// row's amount and carry categories of the row's type); `splits: null` clears
// them back to a single category; omitting the field leaves them unchanged.
export const UpdateTransactionInputSchema = CreateTransactionInputSchema.partial().extend({
  classification: TransactionClassificationSchema.nullable().optional(),
  // Nullable so a detected row can be un-detected. Vendor↔lender matching will
  // occasionally stamp something that isn't a mortgage payment (a lender's $35
  // fee), and without a way to clear the link that row is stuck demanding a
  // principal/interest breakdown it doesn't have.
  mortgageId: z.string().nullable().optional(),
  principalCents: z.number().int().nonnegative().nullable().optional(),
  /** Nullable so a row can be unlinked from a work order it was attached to by mistake. */
  workOrderId: z.string().nullable().optional(),
  splits: z
    .array(
      z.object({
        categoryId: z.string(),
        amountCents: z.number().int().positive(),
      }),
    )
    .min(2) // a one-line "split" is just a category
    .nullable()
    .optional(),
});

// POST /transactions/:id/confirm — rentPaymentId links the (income) transaction
// to that expected rent payment and marks it paid; property/unit then come from
// the lease and any propertyId/unitId here are ignored.
export const ConfirmTransactionInputSchema = z.object({
  categoryId: z.string().optional(), // override; omitted = accept the AI suggestion
  rentPaymentId: z.string().optional(),
  // How the rentPaymentId was chosen: 'manual' = the user hand-picked the
  // charge (picker modal / ambiguous-deposit select), auditing as plain
  // 'user'; omitted or 'suggestion' = accepting an AI-computed match,
  // auditing as 'ai_suggested_user_confirmed'.
  linkSource: z.enum(['suggestion', 'manual']).optional(),
  // Which co-tenant the deposit credits (must be on the charge's lease) — the
  // same attribution `RecordRentPaymentInput.tenantId` carries, so a deposit
  // that arrives through the bank tracks per-tenant shares exactly like one
  // logged by hand. Only meaningful alongside `rentPaymentId`. Omitted, the
  // service infers the tenant when the bank descriptor names exactly one of
  // the lease's tenants, and attributes nobody when it's ambiguous.
  tenantId: z.string().optional(),
  propertyId: z.string().optional(),
  unitId: z.string().optional(),
  classification: TransactionClassificationSchema.optional(), // review time is the natural moment to say "this is a transfer"
  // Confirming a detected mortgage payment is the natural moment to enter its
  // breakdown: principal here, and the remainder either on `categoryId` or
  // across `splits` (which must sum to `amountCents - principalCents`).
  mortgageId: z.string().optional(),
  principalCents: z.number().int().nonnegative().optional(),
  // Confirming a bank expense is the natural moment to say what job it paid
  // for — the expense-side mirror of this card's rent link, and where the
  // unit attribution the ledger otherwise never gets comes from.
  workOrderId: z.string().optional(),
  splits: z
    .array(z.object({ categoryId: z.string(), amountCents: z.number().int().positive() }))
    .min(2)
    .optional(),
});

// Ledger sort fields (whitelist — maps to DB columns server-side).
export const TransactionSortFieldSchema = z.enum(['date', 'amountCents', 'description', 'status']);

export const SortDirectionSchema = z.enum(['asc', 'desc']);

// GET /transactions query filters — also reused verbatim by the MCP
// `list_transactions` tool (ARCHITECTURE §7). Supports two pagination modes:
// `cursor` (infinite scroll) or `offset` (numbered pages); pass one, not both.
export const TransactionListQuerySchema = z.object({
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  propertyId: z.string().optional(),
  type: TransactionTypeSchema.optional(),
  status: TransactionStatusSchema.optional(),
  categoryId: z.string().optional(),
  q: z.string().optional(), // case-insensitive match on description or vendor
  // Property-less (portfolio-level) rows only, when true — the Unassigned NOI
  // bucket's deep link. A plain boolean: the REST route pre-coerces the query
  // string (coerceBooleans), the MCP tool passes a real boolean natively.
  unassigned: z.boolean().optional(),
  sort: TransactionSortFieldSchema.optional(), // default: date desc
  dir: SortDirectionSchema.optional(),
  cursor: z.string().optional(),
  offset: z.number().int().min(0).optional(),
  limit: z.number().int().min(1).max(100).optional(),
});

export const TransactionListResponseSchema = z.object({
  items: z.array(TransactionSchema),
  nextCursor: z.string().nullable(),
  total: z.number().int(), // items matching the filter across all pages
});

// Heuristic rent match computed at review time (never stored, never
// auto-applied): an income bank transaction that looks like a lease's open
// expected rent — exactly the charge's *remaining* balance (full amount, or
// the shortfall of a partial), dated within a window of the due date.
export const RentMatchSuggestionSchema = z.object({
  rentPaymentId: z.string(),
  leaseId: z.string(),
  tenantName: z.string(),
  propertyId: z.string(),
  propertyLabel: z.string(),
  unitId: z.string(),
  unitLabel: z.string(),
  period: PeriodSchema,
  dueDate: z.string().datetime(),
  amountCents: z.number().int().positive(), // the full charge
  paidCents: z.number().int(), // already received; the match completes the difference
  confidence: z.number().min(0).max(1),
  // Tenant the deposit descriptor names, when it does — why the confidence is
  // what it is. Optional so pre-existing fixtures parse; the API always emits it.
  matchedName: z.string().nullable().optional(),
});

// POST /transactions response — the created row plus, for a confirmed income
// entry, the same heuristic rent match the review queue computes: manual rent
// logging otherwise bypasses the tracker entirely, leaving the unit "due" and
// inviting a second (double-counted) ledger row when it's later marked paid.
// Linking stays an explicit user action via POST /transactions/:id/confirm.
export const CreateTransactionResponseSchema = TransactionSchema.extend({
  rentMatch: RentMatchSuggestionSchema.nullable(),
});

// A confirmed transaction this pending item may duplicate (plan §D2): same
// type, exact amount, dated within ±3 days, vendors agreeing or absent on one
// side. Never auto-merged — rendered as a warning; the resolution is Dismiss
// (keep the confirmed row) or confirm anyway. rentPeriod set when the match
// backs a recorded rent payment ("the deposit behind rent you logged
// manually").
export const DuplicateSuggestionSchema = z.object({
  transactionId: z.string(),
  description: z.string(),
  date: z.string().datetime(),
  source: TransactionSourceSchema,
  rentPeriod: PeriodSchema.optional(),
});

// GET /transactions/review — pending_review items with their suggestion
// resolved to a display name.
export const ReviewQueueItemSchema = TransactionSchema.extend({
  aiSuggestedCategoryName: z.string().nullable(),
  rentMatch: RentMatchSuggestionSchema.nullable(),
  // Where the AI category suggestion came from. 'learned' = the account's own
  // vendor→category memory (a past correction) — the UI labels these so the
  // learning is visible. Omitted when unknown; derived fresh at read time.
  suggestionSource: z.enum(['learned', 'keyword', 'fallback']).optional(),
  possibleDuplicate: DuplicateSuggestionSchema.optional(),
});

// Review-queue filters — also the body of the bulk confirm-all/dismiss-all
// endpoints, so a bulk action applies to exactly the filtered set the user is
// looking at (all pages of it, not just the loaded one).
export const ReviewQueueFilterSchema = z.object({
  q: z.string().optional(), // case-insensitive match on description or vendor
  propertyId: z.string().optional(),
  type: TransactionTypeSchema.optional(),
  source: TransactionSourceSchema.optional(),
});

export const ReviewQueueQuerySchema = ReviewQueueFilterSchema.extend({
  cursor: z.string().optional(),
  limit: z.number().int().min(1).max(100).optional(),
});

export const ReviewQueueResponseSchema = z.object({
  items: z.array(ReviewQueueItemSchema),
  nextCursor: z.string().nullable(),
  total: z.number().int(), // items matching the filter across all pages
});

// POST /transactions/review/confirm-all — confirms every filtered item with
// its AI-suggested category; items with no suggestion, below the bulk
// confidence threshold, with a rent match, or flagged as possible duplicates
// are skipped (those stay explicit per-item decisions).
export const ConfirmAllReviewResponseSchema = z.object({
  confirmed: z.number().int(),
  skipped: z.number().int(),
});

// POST /transactions/review/dismiss-all
export const DismissAllReviewResponseSchema = z.object({
  dismissed: z.number().int(),
});

// POST /transactions/receipt — pre-fills the form, never saves.
export const ReceiptScanResponseSchema = z.object({
  vendor: z.string().nullable(),
  amountCents: z.number().int().positive().nullable(),
  date: z.string().datetime().nullable(),
  suggestedCategoryId: z.string().nullable(),
  suggestedPropertyId: z.string().nullable(),
  confidence: z.number().min(0).max(1),
});

// POST /transactions/import — Plaid pull into the review queue.
export const ImportTransactionsResponseSchema = z.object({
  imported: z.number().int(), // new pending_review rows created
  skipped: z.number().int(), // redelivered ids already present (incl. insert races)
  updated: z.number().int(), // Plaid `modified` applied to still-pending rows
  removed: z.number().int(), // Plaid `removed` deleted from still-pending rows
  // Bank `modified`/`removed` changes that targeted an already confirmed or
  // dismissed row: not applied silently — recorded as pending bank-sync
  // discrepancies for the user to accept or dismiss. Omitted when zero (keeps
  // the common no-discrepancy response unchanged).
  flaggedForReview: z.number().int().optional(),
});
