# Home mode — Sprint 1: home space plumbing (PLAN-MYHOME §7 step 0)

**Sprint goal:** an account can have a linked Home space that the API resolves
from the `X-Account-Mode` header, with rental-only routes and tools blocked in
Home mode. No visible change for existing users: no header = today's behavior,
and every existing test passes unchanged.

**Roles:** Claude = PM / Scrum Master / code reviewer / QA. Implementation is
delegated to the local model (`qwen/qwen4-35b-a3b` on `localhost:1235`), and
every change is reviewed before it's kept.

**Decisions taken in sprint planning** (deviations from PLAN-MYHOME):
- **Settings are mirrored, not read through the parent.** The home space copies
  timezone, tax rate, tax-year start and grace settings when it's created, and
  parent settings updates propagate to it. That avoids threading
  `effectiveSettings()` through every service that reads `account.timezone`.
- **Home space email** is synthetic (`home+<parentId>@spaces.hearth.invalid`),
  because `Account.email` is unique. Notifications in Supabase mode already go
  to the User's email.
- **Rental-only tools** are a named set (`RENTAL_ONLY_TOOLS`) merged into the
  existing `deniedTools` mechanism, not a tag on every entry, so the rental tool
  list and its prompt cache are byte-identical.
- **Home categories are rows owned by the home space**, not typed system rows.
  `lib/category-scope.ts` decides visibility: Rental keeps today's
  system-plus-own filter; Home sees only its own. So no `Category.accountType`
  column, and the rental queries return exactly what they did before.
- **The `User` unique-key change ships as one migration.** Postgres applies it
  atomically, and the old container's queries by `supabaseUserId` stay valid SQL
  during the deploy window.

## Backlog

| # | Ticket | Owner | Status |
|---|---|---|---|
| HM-1 | Shared contract: `AccountType`, `AccountMode`, `ACCOUNT_MODE_HEADER`, `HomeSpace` schema | local model | done |
| HM-2 | Prisma schema + migration: `Account.type`, `Account.parentAccountId`, `User` @@unique([supabaseUserId, accountId]), `Category.accountType` | Claude (needs DB) | done |
| HM-3 | Auth: resolve `(sub, mode)`; membership check; cache key; demo mode; request `accountMode` | local model | done |
| HM-4 | `home-space.service` + `GET/POST /api/v1/home/space`; settings mirror; deletion covers home space | local model | done |
| HM-5 | `requireMode('rental')` guard on rental-only routes | local model | done |
| HM-6 | `RENTAL_ONLY_TOOLS` denied in Home mode (chat + MCP) | local model + Claude fix | done |
| HM-7 | Scheduler: home spaces skip monthly review, weekly brief and insights | local model | done |
| HM-8 | Home categories (owned by the home space) + `categoryScope()` for every category lookup | Claude (mechanical, 12 call sites) | done |
| HM-9 | Demo seed: a home space for the demo account | local model + Claude fix | done |
| HM-10 | Tests: `home-space.test.ts` | local model + Claude fix | done |

## Definition of done (every ticket)
- Code reviewed against CLAUDE.md conventions (accountId-first services,
  audited writes with actor, integer cents, shared Zod enums, no Prisma enums).
- `npm run typecheck` passes.
- The API and web suites pass, and the pinned seed numbers are unchanged.

## Sprint review (2026-12-09)

**Result:** all 10 tickets done. Typecheck is clean across workspaces. Web: 520/520.
API: 830/831, plus 13 new tests in `home-space.test.ts`. The one failure is
`devices.test.ts › POST /rent/payments notifies the account devices`, which
**also fails on clean `main`**. Its lease has a hard-coded
`endDate: 2026-12-31` at UTC midnight, so it's date-driven and predates this
sprint. Tracked as a separate fix.

**Delegation stats:** 8 tickets went to `qwen/qwen4-35b-a3b`. Every reply
applied cleanly on the first try. Twice the model repeated its whole reply; once
that applied a duplicate block. The delegate script now skips repeated sections.

**Code-review catches (fixed before merge):**
1. *HM-6:* the agent loop only checked the denied set for **write** tools, so
   Rental-only **read** tools (`list_tenants`, `get_rent_status`…) would still
   have run in Home mode. It now checks every tool, and `accountMode` is threaded
   in so each denial gets the right wording.
2. *HM-8 (found in planning):* the "Mortgage Interest" lookup puts system rows
   first, so a home mortgage payment would have picked up the rental Schedule E
   category. `categoryScope()` fixes this.
3. *Tests:* `auth.test.ts` and `team.test.ts` cleaned up with
   `email endsWith '.invalid'`, which would also have deleted the seeded demo home
   space (`home+…@spaces.hearth.invalid`) for every later file. Narrowed to
   `@users.hearth.invalid`.
4. *HM-10:* the member `POST /home/space` test ran in Home mode, so it tested the
   membership check twice and never the owner-only guard. It now runs in Rental mode.
5. *HM-9:* removed the duplicated demo constants.

**Carried to Sprint 2:**
- The Home-mode chat still *sees* the Rental-only tools; it just can't run them.
  Give Home its own tool list and system prompt (with its own prompt-cache prefix).
- The keyword category suggestions map to rental category names, so Home rows
  get no suggestion yet. Add a household keyword map.
- Reports, the dashboard and insights routes are reachable in Home mode, but
  only show rental-shaped data (nothing leaks; it's account-scoped). Replace them
  with the Home dashboard and reports (PLAN-MYHOME §5).
- The MCP connector has no `mode` argument yet (always Rental).
