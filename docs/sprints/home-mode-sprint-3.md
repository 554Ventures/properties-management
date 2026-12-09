# Home mode — Sprint 3: bank routing, part 1 (PLAN-MYHOME §7 step 2)

**Sprint goal:** one bank connection serves both sides. Each bank account is
assigned Rental, Home or Shared, imports land on that side, and a misrouted row
can be moved. The Home side also gets working Settings and its own assistant
prompts.

**Roles:** Claude = PM / Scrum Master / code reviewer / QA. Every
implementation ticket (HM-21…HM-29), web and tests included, went to the local
model (`qwen/qwen4-35b-a3b`, `localhost:1235`). Claude wrote the contract,
schema and migration, reviewed every diff, and fixed what review and QA found.

## Decisions taken in sprint planning
- **The connection stays on the rental account.** The Home side syncs through
  it: `importFromBank` resolves the rental account first, so an import started
  from Home works.
- **`BankImportRoute` is the dedup authority across sides.** It is written only
  once a home space exists, so accounts without Home keep exactly today's
  behavior (no rows). Every lookup by `externalId` checks both accounts, so a
  side change or a move can never double-import.
- **A side change applies to new imports only** (PLAN §9 decision 6, the
  recommended option). History stays put; the move action fixes single rows.
- **Shared accounts go to Rental for now.** The router, route memory and the
  "Which side?" inbox are the second PR of step 2 (Sprint 4).
- **Plaid accounts come from `/transactions/sync`'s `accounts` array.** That
  needs no new adapter call. Stripe FC accounts come from its stored config.
- **Move is owner-only.** It clears every link into the old side (property,
  unit, category, splits, mortgage breakdown, work order, contractor, recurring
  template), re-suggests a category, puts the row back in review and is audited
  on both sides. A row backing a rent deposit is blocked.
- **`get_home_summary` is a Home-only tool.** It is filtered out of the Rental
  tool list (which stays byte-identical for the prompt cache) and out of MCP,
  which has no mode argument yet. The mock picks its Home scripts by the
  presence of that tool, so it needs no signature change.
- **Settings on Home** hides Account, Integrations and Team (they're
  Rental-only routes) behind a short note. Bank accounts, notifications and
  session settings stay.

## Backlog
| Ticket | What | By |
|---|---|---|
| — | Contract (`BankAccount*`, `MoveTransactionResponse`), schema + migration `bank_routing` | Claude |
| HM-21 | Adapters report `bankAccountId`; Plaid returns `accounts` | local model |
| HM-23 | `bank-routing.service` + `GET/PUT /bank-accounts` | local model |
| HM-24 | Route imports to the right side; cross-side dedup | local model |
| HM-25 | `POST /transactions/:id/move` | local model |
| HM-26 | `get_home_summary` tool, Home mock scripts, Home composer prompts | local model |
| HM-27 | API tests (11) | local model |
| HM-28 | Web: Settings → Bank accounts, Settings on Home, Move to Home/Rental | local model |
| HM-29 | Web tests (9, incl. axe) | local model |

## Review findings (fixed)
- The model repeated whole replies twice (HM-21, HM-23). The second copy's
  edits failed harmlessly, and one left a triple import line, which I removed.
- The agent loop's denial message called a Home-only tool "no permission" on
  Rental. It now says it is Home-only.
- Stdio MCP passes no denied set, so it would have exposed `get_home_summary`.
  It now always skips Home-only tools.
- The real Plaid adapter would crash on a sync response without `accounts`
  (the existing adapter tests). It now reads `accounts ?? []`.
- HM-27 had two test bugs (a missing Plaid connect; a query on a field
  `BankAccountRoute` doesn't have). The code under test was right.

## QA
- Typecheck is clean in all workspaces.
- API: 850/851. The one failure is the date-bound `devices.test.ts` rent-payment
  test, which already fails on main.
- Web: 538/538.
- Browser (dev, demo data):
  - Connecting mock Stripe FC lists "Demo Bank ••4321" under Bank accounts.
  - Setting it to Home confirms in a toast.
  - "Move to Home" on a review row settles as "Moved to Home", and the row shows
    up in the Home review queue.
  - Home Settings shows the shared-settings note and makes no 404 calls.
  - Roost on Home offers the Home prompts and answers equity from
    `get_home_summary`.
- QA found that the Bank accounts list stayed stale after an import. The import
  mutation now invalidates `bank-accounts`.

## Carryovers to Sprint 4+
- **The shared-account router** (mortgage/rent/memory/property-hint rules),
  `VendorRouteMemory`, the "Which side?" inbox and its count badge.
- **Mortgage page** (`/mortgage`), amortization, PMI, cost basis.
- **Chat composer placeholder** still says "Ask about your properties…" on Home.
- **`myhome.554properties.com`** Worker route and Supabase redirect URL (needs
  the owner).
- ~~**MCP `mode` argument.**~~ Done in this branch (see below).

## Addendum — MCP `mode` argument (PLAN-MYHOME §3)
- Every MCP tool takes an optional `mode: 'rental' | 'home'`. Home-only tools
  (`get_home_summary`) default to Home, Rental-only tools default to Rental,
  and shared tools default to the connection's `X-Account-Mode` (Rental if
  absent).
- Side and permissions are resolved per call (`resolveRequestSpace` in
  `plugins/auth.ts`, which re-resolves the Supabase identity for the other
  side). The tool list only hides what the caller's role can't write. Calling
  a tool on the wrong side, with no Home access (403) or with no Home space
  (404) returns an MCP error result. It never falls back to the other side's
  books.
- Stdio reaches the demo Home space as owner. MCP resources stay Rental-only
  for now.
- Tests: `mcp-mode.test.ts` (8, in-process) and 3 HTTP cases in
  `mcp-http.test.ts` (owner reaches Home, member refused, no space → 404 text).
- Local model (MCP-1 wiring, MCP-2 tests): 31.7k completion tokens and 206 s,
  with **nothing applied automatically**. The context paths were given relative
  to `apps/api` rather than the repo root, so the model never saw the files.
  It invented a low-level `Server` rewrite (raw zod as JSON schema; parsing
  with the un-extended schema, which would drop `mode`). Its helper logic and
  the test file were kept; the registration loop was re-applied by hand on
  `McpServer.registerTool`. Lesson: pass repo-root paths.
