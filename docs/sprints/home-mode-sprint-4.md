# Home mode — Sprint 4: bank routing, part 2 (PLAN-MYHOME §5a step 3, §7 step 2)

**Sprint goal:** a Shared bank account routes each row on its own. Rows with a
signal land on the right side with a "wrong side?" chip. Rows with no signal
wait in a small "Which side?" inbox until the owner picks a side.

**Roles:** Claude = PM / Scrum Master / code reviewer / QA. Every
implementation ticket (HM-31…HM-35), tests included, went to the local model
(`qwen/qwen4-35b-a3b`, `localhost:1235`), two or three tickets per review round.
Claude wrote the contract, schema and migration, reviewed every diff, and fixed
what review and QA found.

## Decisions taken in sprint planning
- **Unrouted rows live outside `Transaction`**, in a new
  `UnroutedBankTransaction` table on the rental account. Nothing about them
  shows on either side, so team members can't see them (PLAN §5a privacy rule)
  without changing every ledger query. Picking a side turns the row into an
  ordinary `pending_review` bank row there and deletes the inbox row. A sync's
  `modified` and `removed` apply to inbox rows, and dedup counts them as synced.
- **Router order, first signal wins:** mortgage match (expense, same amount as
  a mortgage recurring template on either side, within 5 days of an
  occurrence; exactly one side must match) → rent match (income; an exact
  rent-charge match, or the descriptor names a tenant of the rental account) →
  `VendorRouteMemory` → property hint (the descriptor contains a rental
  property's nickname, or its "412 maple" number + street) → inbox.
- **`BankImportRoute.reason`** (nullable) records which rule placed a row. The
  review queue returns it as `sharedRouteReason`, which drives the chip. Any
  user route (a move or an inbox choice) writes `reason: null`, so the chip
  goes away after a move.
- **`VendorRouteMemory`** uses the same key as `VendorCategoryMemory`
  (`categoryMemoryKey`). It learns from moves and from inbox choices. A choice
  for the other side flips the memory and resets its count.
- **Split stays Phase 2** (PLAN §9 decision 5). The inbox offers Rental / Home only.
- **Audit:** `bank_inbox.queued`/`updated`/`removed` are actor `system`.
  `bank_inbox.routed` and the bank row it creates are actor `user`. Moves stay
  as in Sprint 3.
- **No AI tool changes.** The Rental tool list is byte-identical: `ai/` and
  `mcp/` are untouched.

## Backlog
| Ticket | What | By |
|---|---|---|
| — | Contract (`BankRouteReason`, `BankInbox*`, `RouteBankInboxItem*`, `Transaction.sharedRouteReason`), schema + additive migration `shared_bank_routing` | Claude |
| HM-31 | Shared-account router, `descriptorNamesProperty`, `learnVendorRoute`, route reason | local model |
| HM-32 | Import path → inbox, inbox-aware sync, `listBankInbox` / `routeBankInboxItem`, memory from moves, review-queue reason, `GET/POST /bank-inbox` | local model |
| HM-33 | API tests (21) | local model |
| HM-34 | Web: "Which side?" page, switch badge, wrong-side chip, Home composer placeholder | local model |
| HM-35 | Web tests (9, incl. axe) | local model |

## Review findings (fixed)
- HM-32 wrote the provider account id from `t.accountId`, a field that doesn't
  exist, in two places. Inbox rows would have lost their bank account, and
  routed rows would have been imported with a wrong shape.
- HM-32 returned inbox items with invented field names (`bankName`, `mask`,
  plus `externalId`/`bankAccountId`) instead of the contract's
  `bankAccountName`/`bankAccountMask`.
- HM-34 used Tailwind classes that aren't design tokens (`bg-accent`,
  `text-ink-inverse`), so the count pill would have rendered unstyled. It now
  uses `bg-brand text-ink-on-brand`. It also showed `••null` when a mask was
  missing, and it disabled every row while any one row was sending.
- **Found by HM-35's member tests:** `usePermissions` reports "owner" until
  `/settings/me` loads, so a member's browser sent one `GET /bank-inbox`. The
  server 403s it, so nothing leaked, but the switch and the page now wait for
  the role before fetching.
- Type and wiring fixes: `noUncheckedIndexedAccess` in the router, the
  `formatUsd` import (`@hearth/shared`), `EmptyState`'s `body` prop.
- Tests: HM-33 had 17 type errors (string dates, a `propertyId` on Tenant,
  `accountId` on `VendorRouteMemory`, lookups by a field the API doesn't return)
  and one wrong assertion (a "one-letter nickname" case whose descriptor still
  named the address). HM-35 matched a date split across text nodes. The code
  under test was right in each case.
- **Harness:** the model's format slips cost no reruns, only a re-apply of the
  saved reply: a missing path line (inferred from where the SEARCH text
  matches), a new file put in the SEARCH half, and a whole file in a bare code
  fence. HM-35 took three calls. The first spent its 32k-token budget on
  reasoning, the second (`/no_think`) emitted a stray tool call, and the third
  (64k budget) worked.

## QA
- Typecheck is clean in all workspaces.
- API: 871/872. The one failure is the date-bound `devices.test.ts`
  rent-payment test, which already fails on main.
- Web: 547/547 (55 files, axe included).
- Browser (an isolated stack: Postgres :5443 with this worktree's own pgdata,
  API :3111, web :5193; demo seed; mock Plaid with both accounts set to Shared):
  - The import routed "ACH CREDIT — RENT T OKAFOR" to Rental (reason `rent`).
    Sherwin-Williams, City of Springfield and Lowe's went to the inbox.
  - The switch shows "Which side? 3" on both sides, as a link with an
    accessible name.
  - The Rental review row shows "Routed to Rental because it looks like rent —
    wrong side?". Its Move to Home button moved the row in one tap and the
    chip disappeared.
  - Sending City of Springfield to Home removed it from the inbox, dropped the
    badge to 2 and put it in Home's review queue. The DB has a
    `VendorRouteMemory` row (`city of springfield` → home), a route
    `routedBy: user, reason: null`, and audit `bank_inbox.routed` by `user`.
  - The Home chat composer says "Ask about your home…".
  - No console errors.

## Token report
| | Prompt | Completion | Calls | Wall time |
|---|---:|---:|---:|---:|
| Local model (`qwen4-35b-a3b`) | 94,297 | 121,192 | 7 (HM-35 ×3) | ~14 min |
| Claude (Opus 5.5), whole sprint | ~294k context at the end | ~45k est. | — | — |

Notes on the Claude figures: the harness logs the local model exactly. Claude's
side comes from the session's context meter. That's about 294k tokens of
context at the end, mostly re-read cached history. Output is estimated: about
9k tokens of ticket specs, about 6k of contract, schema and fixes, plus review
and planning text.

**Estimated savings:** the local model wrote about 87k characters of applied
code and tests (≈22k tokens), and its 121k completion tokens include its
reasoning. Writing that code directly would have cost Claude about 22k output
tokens plus fix iterations. Instead the tickets cost ~9k, so the net saving is
**≈13k Claude output tokens (~55% of the implementation output)**. Claude also
never had to load several large files whole: `transaction.service.ts` (~30k
tokens), `queries.ts`, `ReviewItemCard.tsx` and `BankRouting.test.tsx` went to
the local model. That kept roughly **60–70k tokens** out of Claude's context.
The cost was about 15 minutes of local inference, three HM-35 attempts, and the
review fixes listed above.

## Carryovers to Sprint 5+
- **Split one charge across both sides** (PLAN §5a step 4, Phase 2).
- The demo home space has a mortgage but no recurring template, so the
  mortgage rule can't fire on demo data. Seed one when the Mortgage page lands.
- `usePermissions` reads as owner while `/settings/me` loads. Other
  owner-only queries probably have the same brief over-fetch; audit them.
- From Sprint 3, still open: the Mortgage page, the `myhome.` domain (needs
  the owner), the MCP `mode` argument.
