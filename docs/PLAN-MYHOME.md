# PLAN-MYHOME.md — Home mode in 554 Properties

*Drafted 2026-12-09, revised twice the same day. Status: proposal — decisions in §9 need sign-off before build.*

## 0. The idea in one paragraph

Every account — **including every existing one** — gets a **Rental | Home**
switch in the app shell. Rental is today's landlord product, untouched. Home is
the house you live in: its mortgage, equity, bills, maintenance and documents.
The first time you flip to Home, the app sets your home up; after that, the
switch just changes which side you're looking at. Same login, same app, same
settings. `myhome.554properties.com` is an optional alias that opens on the
Home side.

## 1. Key design decision — what "Home" is under the hood

The user sees **one account with two modes**. Underneath there are two ways to
store it:

| | **A. Linked home space (recommended)** | B. Residence flag on Property |
|---|---|---|
| Storage | Home data lives in a hidden companion `Account` (`type: 'home'`, `parentAccountId` → the rental account), created on first switch | The house is a `Property` with `usage: 'residence'` in the same account |
| Keeping rental books clean | **Automatic.** Every existing service is account-scoped, so nothing to filter | Every aggregate (NOI, occupancy, P&L, balance sheet, Schedule E, insights, dashboard) needs a residence filter, and unassigned transactions are ambiguous. Miss one and the tax report is wrong |
| Privacy from team members | **Home is owner-only by default.** Members of your rental team get no access to the home space | Members see your personal home finances unless every read adds a check |
| One bank login paying both | One connection, routed per bank account and, for shared accounts, per transaction (§5a) | Natural: one feed, tag each row to a property |
| Reuse | Every service, route and tool works unchanged inside the home space | Same, plus the filters |

**Recommendation: A.** It delivers exactly the switch you described, works for
existing accounts with no data migration, and makes leaking home money into the
rental books or to team members structurally impossible rather than a matter of
remembering a filter. The shared-bank-account problem is solved by routing at
import time (§5a).

The rest of this plan assumes A.

## 2. Data model (all additive)

| Change | Notes |
|---|---|
| `Account.type String @default("rental")` | Shared enum `AccountType = 'rental' \| 'home'`. Every existing row is `rental`. |
| `Account.parentAccountId String? @unique` | Set only on home spaces; points at the rental account it belongs to. `@unique` → at most one home per account in v1. Cascade delete with the parent, so account deletion still erases everything. |
| `User`: drop `supabaseUserId @unique`, add `@@unique([supabaseUserId, accountId])` | The owner gets a second `User` row (role `owner`) in the home space. Two-step migration: add the composite unique, then drop the old one. |
| Home categories (no schema change) | Each home space gets the household set (Utilities, Homeowners Insurance, Property Tax, HOA Dues, Repairs & Maintenance, Home Improvements, Mortgage Interest, …) as rows it owns, with no Schedule E line. `lib/category-scope.ts` hides the system Schedule E set from home spaces. |
| `DocumentType` enum extension | `closing`, `deed`, `warranty`, `appraisal`. |
| Phase 2: `Appliance` model | Name, model, purchase date, warranty expiry, linked documents. |

Settings like timezone, tax rate and tax-year start are **owned by the parent
account and mirrored** to the home space: copied at creation and re-copied on
every Settings update (`mirrorSettingsToHomeSpace`). So there's still one
Settings page, and services that read `account.timezone` work unchanged.

## 3. Auth and switching

- The web app sends `X-Account-Mode: rental | home` on every API call.
- The auth plugin resolves the identity to its rental account exactly as today.
  If the mode is `home`, it swaps `request.accountId` to that account's home space
  and checks the identity has a `User` row there (no row → `403`).
- **No header → rental.** The iOS shell, old browser tabs and the MCP connector
  keep working, unchanged.
- **First switch to Home:** `POST /api/home/space` creates the home space, the
  owner `User` row and the home categories, then lands on home onboarding.
  Idempotent: the `@unique` on `parentAccountId` plus P2002 re-read handles a
  double click.
- **Team members:** the switch is hidden for members (no `User` row in the home
  space). The owner can share Home with a member later from Team settings (adds a
  `User` row there with chosen permissions). Not in v1.
- **Identity cache:** keyed by `(sub, mode)`.
- **Demo mode:** the seed creates the demo home space linked to the demo account,
  with its own pinned constants. The rental demo numbers don't change.
- **MCP connector:** *(done — Sprint 3 addendum)* tools gain an optional `mode` argument, defaulting to
  `rental`, so Claude can answer "what's my home equity?" through the same
  connector.

## 4. Web app (one app: `apps/web`)

- **Mode switch:** a two-option segmented control, `Rental | Home`, at the top of
  `SideNav` and in the mobile header. The active mode is stored per device, and the
  URL host is a hint (`myhome.` → Home).
- **On switch:** clear the React Query cache (or key every query by mode), so the
  other side's numbers never flash; navigate to that mode's dashboard.
- **Menus by mode** (`navItems.ts` becomes a function of the mode):
  - Rental (unchanged): Dashboard · Properties · Rent · Money · Maintenance ·
    Documents · Reports
  - Home: Home · Money · Mortgage · Maintenance · Documents · Reports
- **Routes:** rental-only routes (`/properties`, `/units/:id`, `/tenants/:id`,
  `/rent`) redirect to `/` in Home mode. New: `/mortgage`, `/home/profile`,
  later `/maintenance/checklist`, `/appliances`.
- **Reused unchanged:** Money, Review, Add Transaction, Maintenance, Work Orders,
  Contractors, Documents. Their category pickers come from the API, so they show
  the home set automatically.
- **Home onboarding checklist:** address and purchase details → mortgage →
  current value → connect bank → recurring bills.
- **Visual cue:** the Home mode gets a home icon and a "My Home" label in the
  shell header, so you always know which side you're on. It isn't conveyed by
  color alone (a11y rule).
- **Settings** stays one page (rental account), plus a "Home" section for the home
  profile.
- **iOS shell and push** work automatically. Push payloads carry `mode`, so a home
  notification opens the Home side.

## 5. API

- **`requireMode('rental')` guard** on rental-only routes: units, tenants, leases,
  rent, reminders, late fees, Schedule E/rent-roll reports.
- **`/api/home/*`** endpoints (new `home.service.ts`):
  - `POST /home/space` — create the home space (idempotent).
  - `GET /home/summary` — equity, the loan balance (derived), the
    trailing-12-month cost of ownership by category, the monthly PITI.
  - `GET /home/mortgage/:id/amortization?extraPrincipalCents=` — schedule, payoff
    date, interest saved.
  - `GET /home/pmi` — LTV vs. the original value, projected 80%/78% dates.
  - `GET /home/cost-basis` — purchase price + closing costs + capital improvements.
- **Move a transaction between modes:** `POST /transactions/:id/move` (owner
  only), the manual fix for a misrouted row. It moves the row to the sibling
  account, clears property, unit, category, mortgage and work-order links, and
  re-enters it into that side's review queue. It updates the row's
  `BankImportRoute` (§5a), so a re-sync never re-imports it on the old side.
  Audited on both sides. Blocked for rows linked to a rent deposit.

## 5a. One bank, both sides — routing at import

People bank in different ways: some keep separate accounts for rental and home,
some (like us) pay everything from one checking account. The design handles both
with **one bank connection**:

1. **Connect once.** The bank connection (`Integration`) stays on the rental
   account, the parent, and the home space uses it. No second Plaid/Stripe link,
   no second bank fee, and only one place where a sync can fail.
2. **Assign each bank account to a side.** Settings → Bank lists every account
   under the connection (Checking ••1234, Visa ••9876) with a choice: **Rental**,
   **Home** or **Shared**. Default: Rental, so existing behavior doesn't change.
   - **Rental / Home:** every transaction from that account imports straight into
     that side's review queue. People with separate accounts pick once and never
     think about it again.
   - **Shared:** each transaction is routed individually (step 3).
3. **Route shared transactions with suggestions, never silently.** Each
   transaction from a Shared account goes to the side the router suggests, still
   `pending_review` like every bank import today, with a visible "Routed to Home
   — wrong side?" chip that moves it in one tap. The router, in order:
   - **Mortgage match:** the amount and date match a mortgage's recurring
     template → that mortgage's side. Your home mortgage paid from the shared
     checking account lands on Home automatically.
   - **Rent match:** a deposit that matches a tenant or open charge (existing
     name-matching) → Rental.
   - **Route memory:** a new `VendorRouteMemory` (same pattern as
     `VendorCategoryMemory`). The first time you move a Con Edison bill to Home,
     later Con Edison bills route to Home.
   - **Property hint:** the descriptor names a rental property's address or
     nickname → Rental.
   - **No signal:** it goes to a small **"Which side?"** inbox shown in both modes
     (a count badge on the switch), with Rental / Home / Split buttons.
4. **Split one charge across both sides** (rare — one insurance bill covering
   both, or a Costco run): it creates a row on each side for its portion, both
   linked to the same bank `externalId` through `BankImportRoute`, so sums always
   equal the bank amount. Phase 2; v1 offers Rental / Home only.
5. **Transfers between your own accounts** (e.g. moving money from the rental
   checking to the home checking) are classified `transfer` and excluded from both
   sides, exactly as today.

Data model additions:

| Change | Notes |
|---|---|
| `PlaidBankTransaction.bankAccountId` | Plaid's `account_id` on each transaction (Stripe FC already syncs per account). Additive. |
| `BankAccountRoute` (`integrationId`, `bankAccountId`, `side`, `mask`, `name`) | The per-bank-account Rental / Home / Shared choice. |
| `BankImportRoute` (`parentAccountId`, `externalId` @@unique, `routedToAccountId`, `routedBy` = rule/user) | The single source of truth for where each bank transaction went. Import checks it before inserting, so a transaction is never imported on both sides, and a move or re-sync can't duplicate it. |
| `VendorRouteMemory` (`parentAccountId`, `vendorKey`, `side`, `hitCount`) | Learns from moves and inbox choices. |

Rules this keeps:
- **Nothing auto-confirms.** A routed row is still `pending_review` on its side;
  routing only decides *which* review queue it waits in.
- **Writes audit.** Routing by rule is actor `system`; a move or inbox choice is
  `user`.
- **Privacy.** The "Which side?" inbox is owner-only, since unrouted shared rows
  may be personal. Members only ever see rows once they've been routed to Rental.
- **AI tools:** add `modes: AccountType[]` to each entry in `ai/tools.ts`. Rent,
  lease and tenant tools are rental-only; new home tools (`get_home_summary`,
  `get_amortization`, `get_cost_basis`) are home-only. The system prompt and mock
  scripts branch by mode, with composer prompts kept in sync.
- **Scheduler:** jobs iterate accounts and branch by type. Home spaces skip rent
  and rent insights, and get home insights (warranty expiring, PMI removable, bill
  well above its 12-month average).
- **Reports in Home mode:** Annual home summary (interest, property tax,
  insurance, improvements; informational, not tax advice) and Cost of ownership.

## 6. Features by phase

### Phase 1 — know what the house costs and what you own of it
1. Home profile and starting cost basis.
2. Mortgage: amortization, payoff date, extra-principal what-if, PMI tracker.
3. Value and equity over time (owner-entered valuations; chart + table).
4. Household bills: bank feed with per-account routing and shared-account
   routing (§5a), manual/receipt entry, home categories, recurring templates,
   the move-between-modes action.
5. Home dashboard: equity, monthly cost of ownership, upcoming bills, review count.
6. Documents vault.
7. Roost with home tools.

### Phase 2 — look after it
- A seasonal maintenance checklist (becomes work orders).
- An appliance and warranty registry with expiry reminders.
- An improvements log feeding the adjusted cost basis (§121 at sale).

### Phase 3 — plan with it
- Annual home summary report; a refinance break-even check.
- A net-worth card showing rental equity + home equity, readable from both modes
  (the one cross-space read, through a single service function using
  `parentAccountId`).
- Sharing Home with a team member.

### Out of scope
- Full personal budgeting; automatic home-value estimates.

## 7. Build order (each step a separate PR, prod-deployable)

0. **Home space plumbing** *(done — Sprint 1, docs/sprints/home-mode-sprint-1.md)*:
   `Account.type` + `parentAccountId`, the `User` composite-unique migration,
   `X-Account-Mode` resolution + membership check, `POST /home/space`, settings
   mirroring, the `requireMode` guard, Rental-only tool denial, scheduler
   branching, home categories + `categoryScope`, the demo home space + constants. Tests: no header = today's behavior; a member can't
   reach Home; Home can't reach rental routes or tools; rental pinned numbers
   unchanged. *No visible change yet.*
1. **The switch:** the segmented control, mode-aware menus and routes, cache reset
   on switch, home onboarding, the `myhome.` custom domain and Supabase redirect.
2. **Bank routing (§5a):** *(done — part 1 Sprint 3, part 2 Sprint 4: docs/sprints/home-mode-sprint-3.md, home-mode-sprint-4.md)* `bankAccountId` on imports, `BankAccountRoute` +
   Settings UI, `BankImportRoute` dedup, the move action. Then a second PR for
   the shared-account router, route memory and the "Which side?" inbox.
3. **Home features:** the remaining Phase 1 items, roughly a PR each.
4. Phase 2, then Phase 3.

## 8. Risks

- **Identity migration:** touches every authenticated request. Additive-first;
  no-header = rental keeps every existing client working.
- **Bank routing and the move action:** the riskiest new writes (two accounts,
  dedup, rent-link guards). `BankImportRoute` is the one dedup authority. Tests:
  re-sync after a move doesn't re-import; a bank account switched from Shared to
  Home doesn't re-route history (only new imports); existing rental imports are
  unchanged when no routes exist.
- **Settings drift:** a new account setting must be added to
  `mirrorSettingsToHomeSpace` too, or the home space keeps its creation-time copy.
- **Category leakage:** any new category lookup must go through
  `categoryScope()`, or a home space sees the Schedule E set. Covered by a test.
- **Account deletion:** must cascade to the home space, and `DeletionLog` should
  record both. Add to the existing erasure test.

## 9. Open decisions

1. **Storage approach (§1):** linked home space (recommended) vs. a residence flag
   on Property.
2. **Home visible to team members:** owner-only in v1 (recommended), or shared by
   default?
3. **One home per account** in v1 (recommended), or several homes on the Home
   side?
4. **The `myhome.` alias:** keep it (recommended), or the switch only?
5. **Splitting one charge across both sides:** Phase 2 (recommended), or needed
   in v1?
6. **Changing a bank account's side:** applies to new imports only
   (recommended), or offer to re-route past transactions too?
