# Home mode — Sprint 2: the switch (PLAN-MYHOME §7 step 1)

**Sprint goal:** an owner can switch between Rental and Home in the app. Home
has its own menu, a dashboard (value, mortgage balance, equity, review queue)
and a "My home" profile. The assistant on the Home side knows it isn't a rental.
Rental stays byte-identical: no header is sent, and the tool list and prompt
cache are unchanged.

**Roles:** Claude = PM / Scrum Master / code reviewer / QA. API tickets were
delegated to the local model (`qwen/qwen4-35b-a3b`, `localhost:1235`). The web
shell tickets were written directly because they're a11y-sensitive. Every
change was reviewed.

**Stacks on** `feat/home-space-step0` (PR #74).

## Decisions taken in sprint planning
- **The mode is a module-level store** (`state/accountMode.ts`), not React
  context, because `api/client.ts` and `api/sse.ts` read it outside React. It's
  persisted per device in localStorage. The `myhome.` host opens on Home.
- **The header is sent only on Home.** Rental requests carry no
  `x-account-mode`, so they're identical to pre-Home traffic.
- **Home-space calls pin Rental** (`api.getRental` / `api.postRental`), since
  `/home/space` only exists there.
- **The switch clears the whole query cache** (cancel, then clear) and remounts
  the chat provider, keyed by mode. Query keys stay mode-free.
- **The first switch creates the home space** (`POST /home/space` is
  idempotent). The switch is owner-only, matching v1's "members have no Home".
- **The house is the home space's single Property, with no units.** It gets its
  own `PUT /home/profile` rather than loosening the rental `units.min(1)`
  contract.
- **The Home tool list drops `RENTAL_ONLY_TOOLS`.** The static prompt block is
  untouched (so it stays cached), and only the volatile line changes.

## Backlog

| # | Ticket | Owner | Status |
|---|---|---|---|
| HM-11 | Home tool list: `anthropicToolDefs(mode)` drops rental-only tools | local model | done |
| HM-11 | Home volatile prompt line (`accountType: 'home'`) | local model | done |
| HM-12 | Household keyword rules + Home fallbacks in `suggestCategory` | local model | done |
| HM-13 | `GET/PUT /home/profile`, `GET /home/summary` (+ shared schemas) | local model | done |
| HM-15 | Mode store + `X-Account-Mode` in client, SSE and downloads | local model | done |
| HM-16 | Mode-aware `navItems` (desktop + mobile tabs + More sheet) | Claude | done |
| HM-17 | `ModeSwitch` segmented control (SideNav + mobile More sheet) | Claude | done |
| HM-18 | Route guards `RentalOnly` / `HomeOnly`, Home dashboard at `/` | Claude | done |
| HM-19 | `HomeDashboard` + `HomeProfilePage` | Claude | done |
| HM-20 | Tests: `home-sprint2.test.ts` (API, 9), `HomeMode.test.tsx` (web, 9 incl. axe) | Claude | done |

## Sprint review

**QA results**
- `npm run typecheck`: clean.
- Web: 53 files, 529/529 (+9 new). The `BottomTabBar` harness gained a
  QueryClient, because the More sheet now hosts the switch.
- API: 839/840 (+9 new). The one failure is the date-bound
  `devices.test.ts › POST /rent/payments`, which fails on a clean `main` too
  (tracked separately).
- Browser (demo, dev-full): Rental → Home creates the home space and lands on
  the Home dashboard ($640,000 value, $478,500 balance, $161,500 equity). `/rent`
  redirects to `/`. Money loads. Home → Rental restores the full dashboard.

**Review catches**
- HM-11: the model added a second `@hearth/shared` import in `prompts.ts`.
  Merged it into the existing one.
- QA: Money on Home fired `GET /integrations` (Rental-only), giving four 404s.
  `useIntegrations` is now disabled on Home until bank routing lands.
- Prettier reformatted untouched lines in `queries.ts` / `navLink.tsx`. Those
  were reverted so the diff stays reviewable.

**Carryovers to Sprint 3+**
- **Settings on Home:** account settings, team and integrations 404 on the
  Home side. Settings should read and write the parent (pin Rental) or show a
  Home-specific subset.
- **Composer prompts:** the chat's suggested prompts and the mock scripts are
  rental-themed. Add a Home set.
- **Mortgage page** (`/mortgage`) and the Home cost-basis / PMI endpoints
  (PLAN §5, step 3).
- **Bank routing** (PLAN §5a, step 2): connections stay on Rental, and imports
  are routed by account and rules, with the "Which side?" inbox.
- **`myhome.554properties.com`:** the client hint is shipped (`isHomeHost`).
  The Worker custom-domain route and the Supabase redirect URL are deploy-time
  steps for the owner.
- **MCP `mode` argument**, so external clients can reach the Home side.
