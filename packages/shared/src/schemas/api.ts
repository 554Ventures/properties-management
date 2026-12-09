// Per-route request/response schema hub (ARCHITECTURE §3). Every schema named
// in the API contract is exported from here, grouped by resource.
import { z } from 'zod';

// Error envelope for every non-2xx response: { error: { code, message, fields?, detail? } }
export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    fields: z.record(z.string()).optional(),
    detail: z.record(z.string()).optional(), // structured context, e.g. import_rate_limited's nextAllowedAt
  }),
});

// Settings / account
export * from './account';

// Team / multi-user account (members, invites, per-member permissions)
export * from './team';

// Home mode — the linked Home space of an account
export * from './home';

// Privacy Policy / ToS consent capture
export * from './consent';

// Properties (incl. PnL shapes, PropertyWithStats, detail composites)
export * from './property';

// Mortgages (per-property liabilities; statement-checkpoint balances)
export * from './mortgage';

// Recurring transaction templates (scheduler drafts them into the review queue)
export * from './recurring';

// Property valuations (owner-provided asset values; append-only history)
export * from './valuation';

// Units
export * from './unit';

// Unit management composites (detail: lease history, payments, P&L)
export * from './unit-management';

// Tenants
export * from './tenant';

// Leases (incl. renewal draft + e-sign)
export * from './lease';

// Lease management composites (detail, tenant add, renewal accept)
export * from './lease-management';

// Contractors (maintenance directory; list rows carry derived usage stats)
export * from './contractor';

// Transactions (incl. review queue, receipt scan, bank import)
export * from './transaction';

// Bank-sync discrepancies (post-confirm bank corrections surface + sync health)
export * from './bank-discrepancy';

// Categories
export * from './category';

// Rent (tracker, payments, payment links, reminders)
export * from './rent';

// Reports (library, generate, detail, email)
export * from './report';

// Insights
export * from './insight';

// Weekly AI brief (weekly_brief report data + latest endpoint)
export * from './weekly-brief';

// Notification preferences (per-user delivery toggles for scheduler pushes/emails)
export * from './notification';

// Dashboard (KPIs, cashflow series, activity, daily insight)
export * from './dashboard';

// Integrations
export * from './integration';

// Push notification devices (mobile shell)
export * from './device';

// Beta feedback ("Send feedback" in the app shell)
export * from './feedback';

// Onboarding (getting-started checklist for new accounts)
export * from './onboarding';

// Documents (uploaded files attached to entities)
export * from './document';

// Chat content blocks + sessions/messages + SSE protocol
export * from './chat-blocks';
export * from './chat';

// Maintenance work orders (PRD §5.10)
export * from './work-order';
