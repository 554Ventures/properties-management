// Every key seed figure lives here as a named constant, imported by BOTH
// prisma/seed.ts and the tests (ARCHITECTURE "Risks": seed-number drift).
// Change a number here and the dashboard tests change with it.
import { addMonthsToPeriod, currentPeriod, monthStart } from '../src/lib/dates';
import {
  NON_RENTAL_INCOME_CATEGORY,
  NOT_ON_SCHEDULE_E,
  SCHEDULE_E_RENTS_LINE,
} from '../src/lib/schedule-e';
import { slugify } from '../src/lib/strings';

// ── demo account ─────────────────────────────────────────────────────────────
export const DEMO_EMAIL = 'demo@hearth.app';
export const DEMO_NAME = 'Sam Landlord';
export const DEMO_TIMEZONE = 'America/New_York';
export const DEMO_TAX_RATE_PCT = 20;
export const DEMO_GRACE_DAYS = 0;

// ── portfolio (§10: 9 properties, 14 units, all occupied) ────────────────────
export interface SeedUnitSpec {
  label: string;
  rentCents: number;
  marketRentCents: number;
  bedrooms: number;
  bathrooms: number;
  tenantName: string;
  tenantEmail: string;
  /** 'online' | 'manual' → paid this month; number → days late (unpaid). */
  payment: 'online' | 'manual' | number;
  leaseStartMonthsAgo: number;
  leaseEndDaysFromToday: number;
  esignSigned?: boolean;
}

export interface SeedPropertySpec {
  key: string;
  addressLine1: string;
  city: string;
  state: string;
  zip: string;
  acquisitionYear: number;
  acquisitionCostCents: number;
  units: SeedUnitSpec[];
}

export const OKAFOR_NAME = 'T. Okafor';
export const PARK_NAME = 'D. Park';
export const CHEN_NAME = 'M. Chen';
export const NOVAK_NAME = 'S. Novak';
export const BIRCH_ADDRESS = '5 Birch Ln';

export const OKAFOR_DAYS_LATE = 6;
export const PARK_DAYS_LATE = 3;
export const OKAFOR_RENT_CENTS = 115000;
export const PARK_RENT_CENTS = 98500;
// Co-tenant fixture (TRUSTWORTHY_TRANSACTIONS_PLAN §C4): D. Park's lease is
// shared with a second tenant, $492.50 each of the $985 charge. Park stays
// primary, so tenantName-keyed assertions are unaffected; adds one tenant row
// and changes NO money KPI (shares don't alter charges or collections).
export const PARK_COTENANT_NAME = 'R. Osei';
export const PARK_SHARE_CENTS = PARK_RENT_CENTS / 2; // 49250
export const CHEN_LEASE_END_DAYS = 45;
export const NOVAK_LEASE_END_DAYS = 58;

const email = (name: string) => `${slugify(name)}@example.com`;

export const SEED_PROPERTIES: SeedPropertySpec[] = [
  {
    key: 'maple', addressLine1: '12 Maple St', city: 'Springfield', state: 'IL', zip: '62704',
    acquisitionYear: 2019, acquisitionCostCents: 21500000,
    units: [
      { label: 'Main', rentCents: 125000, marketRentCents: 129500, bedrooms: 3, bathrooms: 2, tenantName: 'J. Rivera', tenantEmail: email('J. Rivera'), payment: 'online', leaseStartMonthsAgo: 18, leaseEndDaysFromToday: 320 },
    ],
  },
  {
    key: 'oak', addressLine1: '88 Oak Ave', city: 'Springfield', state: 'IL', zip: '62704',
    acquisitionYear: 2018, acquisitionCostCents: 41200000,
    units: [
      { label: 'A', rentCents: 87500, marketRentCents: 91000, bedrooms: 2, bathrooms: 1, tenantName: 'K. Whitfield', tenantEmail: email('K. Whitfield'), payment: 'online', leaseStartMonthsAgo: 14, leaseEndDaysFromToday: 400 },
      { label: 'B', rentCents: 87500, marketRentCents: 91000, bedrooms: 2, bathrooms: 1, tenantName: 'A. Osei', tenantEmail: email('A. Osei'), payment: 'manual', leaseStartMonthsAgo: 26, leaseEndDaysFromToday: 210 },
      { label: 'C', rentCents: 90000, marketRentCents: 93000, bedrooms: 2, bathrooms: 1.5, tenantName: 'R. Delgado', tenantEmail: email('R. Delgado'), payment: 'online', leaseStartMonthsAgo: 9, leaseEndDaysFromToday: 500 },
    ],
  },
  {
    key: 'birch', addressLine1: BIRCH_ADDRESS, city: 'Springfield', state: 'IL', zip: '62703',
    acquisitionYear: 2021, acquisitionCostCents: 29800000,
    units: [
      { label: '1', rentCents: PARK_RENT_CENTS, marketRentCents: 101500, bedrooms: 2, bathrooms: 1, tenantName: PARK_NAME, tenantEmail: email(PARK_NAME), payment: PARK_DAYS_LATE, leaseStartMonthsAgo: 12, leaseEndDaysFromToday: 180 },
      { label: '2', rentCents: 94000, marketRentCents: 96500, bedrooms: 2, bathrooms: 1, tenantName: 'L. Nguyen', tenantEmail: email('L. Nguyen'), payment: 'online', leaseStartMonthsAgo: 20, leaseEndDaysFromToday: 365 },
    ],
  },
  {
    key: 'cedar', addressLine1: '21 Cedar Ct', city: 'Springfield', state: 'IL', zip: '62702',
    acquisitionYear: 2020, acquisitionCostCents: 19900000,
    units: [
      { label: 'Main', rentCents: OKAFOR_RENT_CENTS, marketRentCents: 119500, bedrooms: 3, bathrooms: 1.5, tenantName: OKAFOR_NAME, tenantEmail: email(OKAFOR_NAME), payment: OKAFOR_DAYS_LATE, leaseStartMonthsAgo: 10, leaseEndDaysFromToday: 270, esignSigned: true },
    ],
  },
  {
    key: 'pine', addressLine1: '9 Pine Rd', city: 'Springfield', state: 'IL', zip: '62702',
    acquisitionYear: 2022, acquisitionCostCents: 24600000,
    units: [
      { label: '1', rentCents: 79500, marketRentCents: 82500, bedrooms: 1, bathrooms: 1, tenantName: 'H. Brooks', tenantEmail: email('H. Brooks'), payment: 'manual', leaseStartMonthsAgo: 16, leaseEndDaysFromToday: 430 },
      { label: '2', rentCents: 81500, marketRentCents: 84000, bedrooms: 1, bathrooms: 1, tenantName: NOVAK_NAME, tenantEmail: email(NOVAK_NAME), payment: 'online', leaseStartMonthsAgo: 11, leaseEndDaysFromToday: NOVAK_LEASE_END_DAYS },
    ],
  },
  {
    key: 'willow', addressLine1: '140 Willow Way', city: 'Springfield', state: 'IL', zip: '62711',
    acquisitionYear: 2023, acquisitionCostCents: 20100000,
    units: [
      { label: 'Main', rentCents: 117500, marketRentCents: 122000, bedrooms: 3, bathrooms: 2, tenantName: CHEN_NAME, tenantEmail: email(CHEN_NAME), payment: 'online', leaseStartMonthsAgo: 11, leaseEndDaysFromToday: CHEN_LEASE_END_DAYS },
    ],
  },
  {
    key: 'elm', addressLine1: '7 Elm St', city: 'Springfield', state: 'IL', zip: '62701',
    acquisitionYear: 2018, acquisitionCostCents: 14700000,
    units: [
      { label: 'Main', rentCents: 95000, marketRentCents: 97500, bedrooms: 2, bathrooms: 1, tenantName: 'P. Iyer', tenantEmail: email('P. Iyer'), payment: 'online', leaseStartMonthsAgo: 24, leaseEndDaysFromToday: 240 },
    ],
  },
  {
    key: 'aspen', addressLine1: '310 Aspen Dr', city: 'Springfield', state: 'IL', zip: '62712',
    acquisitionYear: 2024, acquisitionCostCents: 23900000,
    units: [
      { label: '1', rentCents: 78000, marketRentCents: 80500, bedrooms: 1, bathrooms: 1, tenantName: 'C. Marsh', tenantEmail: email('C. Marsh'), payment: 'manual', leaseStartMonthsAgo: 8, leaseEndDaysFromToday: 380 },
      { label: '2', rentCents: 79000, marketRentCents: 81000, bedrooms: 1, bathrooms: 1, tenantName: 'E. Fontaine', tenantEmail: email('E. Fontaine'), payment: 'online', leaseStartMonthsAgo: 8, leaseEndDaysFromToday: 300 },
    ],
  },
  {
    key: 'juniper', addressLine1: '55 Juniper Blvd', city: 'Springfield', state: 'IL', zip: '62711',
    acquisitionYear: 2021, acquisitionCostCents: 26400000,
    units: [
      { label: 'Main', rentCents: 141500, marketRentCents: 146000, bedrooms: 4, bathrooms: 2.5, tenantName: 'G. Almeida', tenantEmail: email('G. Almeida'), payment: 'online', leaseStartMonthsAgo: 30, leaseEndDaysFromToday: 460 },
    ],
  },
];

// ── financing & value (PLAN-REAL-EQUITY Phase 1 item 6) ──────────────────────
// SEED_PROPERTIES[0] ('maple', $215,000 at cost) is the only property with a
// mortgage and a valuation; the other eight have neither, so the balance sheet
// exercises the market-value line AND the at-cost fallback. Both are records,
// not money movement — NO Transaction rows back them, which is precisely why
// every KPI pinned below still holds. The lender matches the vendor on the
// seeded Mortgage Interest expense so the demo reads as one loan.
export const MAPLE_MORTGAGE_LENDER = 'First Federal Bank';
export const MAPLE_MORTGAGE_BALANCE_CENTS = 18_200_000; // $182,000 statement checkpoint
export const MAPLE_VALUATION_CENTS = 26_800_000; // $268,000 owner estimate

// ── the mortgage payment as a standing instruction (Phase 2b item 9) ─────────
// One RecurringTemplate on the Maple mortgage, seeded with
// `lastDraftedOccurrence` ALREADY stamped at the occurrence due today: a daily
// jobs run — in the demo or in the test suite — must draft nothing, or the
// pinned REVIEW_QUEUE_ITEMS count and the pending-review insight built on it
// would move. Like the mortgage above, no Transaction backs it, so every money
// KPI pinned below is untouched.
export const MAPLE_MORTGAGE_PAYMENT_DAY = 5; // due the 5th, matching the trailing interest line
export const MAPLE_MORTGAGE_PAYMENT_CENTS = 386_000; // $3,860 total debit
/** $660 of each payment buys down the loan; the $3,200 remainder is exactly the
 *  trailing 'Mortgage Interest' expense, so the demo reads as one loan. */
export const MAPLE_MORTGAGE_PRINCIPAL_CENTS = 66_000;
/** Balance-sheet property assets: Maple at market value + the other eight at
 *  cost (the "Operating cash (period net)" line is range-dependent and is not
 *  pinned). Self-checked against SEED_PROPERTIES by the seed. */
export const BALANCE_SHEET_PROPERTY_ASSETS_CENTS = 227_400_000;

// ── pinned KPI figures (asserted by seed AND tests) ──────────────────────────
export const TOTAL_UNITS = 14;
export const PAID_UNITS = 12;
export const RENT_COLLECTED_PCT = 86; // round(12/14 × 100)
export const RENT_ROLL_CENTS = 1369500; // $13,695/mo
export const COLLECTED_MTD_CENTS = 1156000; // roll − Okafor − Park
export const OUTSTANDING_MTD_CENTS = OKAFOR_RENT_CENTS + PARK_RENT_CENTS; // 213500
export const EXPENSES_MTD_CENTS = 311000; // $3,110 itemized below
export const NET_CASHFLOW_MTD_CENTS = COLLECTED_MTD_CENTS - EXPENSES_MTD_CENTS; // 845000
export const TAX_SET_ASIDE_CURRENT_CENTS = 169000; // 845000 × 20%
export const TAX_SET_ASIDE_TARGET_CENTS = 270000; // 450000 × 3 × 20%
export const AVG_TRAILING_NET_CENTS = 450000; // trailing 6 full months

// ── current-month expenses = $3,110 (§10, itemized) ──────────────────────────
export interface SeedExpenseSpec {
  categoryName: string;
  amountCents: number;
  vendor: string;
  description: string;
  propertyKey: string | null; // null = portfolio-level
  day: number; // day of month (clamped to today for the current month)
}

export const CURRENT_MONTH_EXPENSES: SeedExpenseSpec[] = [
  { categoryName: 'Repairs', amountCents: 48000, vendor: 'Reyes Plumbing', description: 'Plumbing repair — Unit B bathroom', propertyKey: 'oak', day: 2 },
  { categoryName: 'Utilities', amountCents: 64000, vendor: 'City of Springfield Utilities', description: 'Water & electric service', propertyKey: 'birch', day: 2 },
  { categoryName: 'Insurance', amountCents: 78000, vendor: 'Granite State Insurance', description: 'Landlord policy premium', propertyKey: null, day: 1 },
  { categoryName: 'Landscaping', amountCents: 31000, vendor: 'GreenScape Co.', description: 'Monthly grounds service', propertyKey: 'maple', day: 1 },
  { categoryName: 'Cleaning & Maintenance', amountCents: 22000, vendor: 'Sparkle Cleaning', description: 'Common area cleaning', propertyKey: 'aspen', day: 2 },
  { categoryName: 'Supplies', amountCents: 18000, vendor: 'HD Supply', description: 'Filters and hardware', propertyKey: 'pine', day: 3 },
  { categoryName: 'HOA Fees', amountCents: 50000, vendor: 'Juniper Blvd HOA', description: 'Monthly HOA dues', propertyKey: 'juniper', day: 1 },
];

// ── trailing 6 full months (oldest first: M−6 … M−1) ─────────────────────────
// Monthly income is the full rent roll; expense totals are pinned so that
// avg net = (1369500 − avg expenses) = exactly $4,500.
export const TRAILING_EXPENSE_TOTALS_CENTS = [948000, 891000, 965000, 873000, 924000, 916000];

/** Recurring every trailing month (portfolio unless a propertyKey is set). */
export const TRAILING_FIXED_EXPENSES: SeedExpenseSpec[] = [
  { categoryName: 'Insurance', amountCents: 78000, vendor: 'Granite State Insurance', description: 'Landlord policy premium', propertyKey: null, day: 2 },
  { categoryName: 'Property Management', amountCents: 68000, vendor: 'Keystone Property Management', description: 'Management fee', propertyKey: null, day: 3 },
  { categoryName: 'Mortgage Interest', amountCents: 320000, vendor: 'First Federal Bank', description: 'Mortgage interest', propertyKey: null, day: 5 },
  { categoryName: 'HOA Fees', amountCents: 50000, vendor: 'Juniper Blvd HOA', description: 'Monthly HOA dues', propertyKey: 'juniper', day: 6 },
  { categoryName: 'Landscaping', amountCents: 31000, vendor: 'GreenScape Co.', description: 'Monthly grounds service', propertyKey: null, day: 8 },
  { categoryName: 'Cleaning & Maintenance', amountCents: 22000, vendor: 'Sparkle Cleaning', description: 'Common area cleaning', propertyKey: null, day: 10 },
  { categoryName: 'Supplies', amountCents: 18000, vendor: 'HD Supply', description: 'Filters and hardware', propertyKey: null, day: 12 },
];

/**
 * Utilities at 5 Birch Ln per trailing month (M−6 … M−1). The 120/130 → 640
 * step in the last three months is what makes the current month's $640 fire
 * the expense_spike rule ($640 > 125% × avg($120, $130, $640)).
 */
export const BIRCH_UTILITIES_BY_MONTH_CENTS = [34000, 35000, 33000, 12000, 13000, 64000];

/** One-off lines per trailing month (index 0 = M−6 … index 5 = M−1). */
export const TRAILING_EXTRA_EXPENSES: SeedExpenseSpec[][] = [
  [
    { categoryName: 'Property Taxes', amountCents: 190000, vendor: 'Springfield County Treasurer', description: 'Property tax installment', propertyKey: null, day: 15 },
    { categoryName: 'Repairs', amountCents: 85000, vendor: 'Reyes Plumbing', description: 'Water heater valve replacement', propertyKey: 'oak', day: 14 },
    { categoryName: 'Legal & Professional', amountCents: 52000, vendor: 'Hale & Co. CPA', description: 'Bookkeeping', propertyKey: null, day: 20 },
  ],
  [
    { categoryName: 'Property Taxes', amountCents: 190000, vendor: 'Springfield County Treasurer', description: 'Property tax installment', propertyKey: null, day: 15 },
    { categoryName: 'Repairs', amountCents: 43000, vendor: 'Apex Handyman', description: 'Deck board replacement', propertyKey: 'pine', day: 14 },
    { categoryName: 'Legal & Professional', amountCents: 36000, vendor: 'Hale & Co. CPA', description: 'Bookkeeping', propertyKey: null, day: 20 },
  ],
  [
    { categoryName: 'Property Taxes', amountCents: 190000, vendor: 'Springfield County Treasurer', description: 'Property tax installment', propertyKey: null, day: 15 },
    { categoryName: 'Repairs', amountCents: 112000, vendor: 'Rapid Water Heater Co.', description: 'Water heater replacement', propertyKey: 'elm', day: 18 },
    { categoryName: 'Legal & Professional', amountCents: 43000, vendor: 'Hale & Co. CPA', description: 'Bookkeeping + filing prep', propertyKey: null, day: 20 },
  ],
  [
    { categoryName: 'Property Taxes', amountCents: 190000, vendor: 'Springfield County Treasurer', description: 'Property tax installment', propertyKey: null, day: 15 },
    { categoryName: 'Repairs', amountCents: 54000, vendor: 'Apex Handyman', description: 'Gutter and downspout repair', propertyKey: 'cedar', day: 14 },
    { categoryName: 'Legal & Professional', amountCents: 30000, vendor: 'Hale & Co. CPA', description: 'Bookkeeping', propertyKey: null, day: 20 },
  ],
  [
    { categoryName: 'Property Taxes', amountCents: 190000, vendor: 'Springfield County Treasurer', description: 'Property tax installment', propertyKey: null, day: 15 },
    { categoryName: 'Repairs', amountCents: 98000, vendor: 'Reyes Plumbing', description: 'Main line snaking + fixture swap', propertyKey: 'willow', day: 14 },
    { categoryName: 'Legal & Professional', amountCents: 36000, vendor: 'Hale & Co. CPA', description: 'Bookkeeping', propertyKey: null, day: 20 },
  ],
  [
    // M−1 carries the wireframe comparison anchors: roof repair $1,200 at
    // 12 Maple St and utilities $640 (the Birch series above).
    { categoryName: 'Repairs', amountCents: 120000, vendor: 'Summit Roofing', description: 'Roof repair — flashing and shingles', propertyKey: 'maple', day: 14 },
    { categoryName: 'Repairs', amountCents: 62000, vendor: 'Reyes Plumbing', description: 'Kitchen sink and disposal', propertyKey: 'elm', day: 18 },
    { categoryName: 'Legal & Professional', amountCents: 83000, vendor: 'Hale & Co. CPA', description: 'Mid-year tax planning session', propertyKey: null, day: 20 },
  ],
];

// ── review queue (3 pending bank transactions) ───────────────────────────────
export const REVIEW_QUEUE_ITEMS = [
  { description: 'HD SUPPLY #443', vendor: 'HD Supply', amountCents: 16400, suggestedCategoryName: 'Supplies', confidence: 0.84, daysAgo: 2 },
  { description: 'CITY OF SPRINGFIELD WATER', vendor: 'City of Springfield', amountCents: 12800, suggestedCategoryName: 'Utilities', confidence: 0.91, daysAgo: 4 },
  { description: 'AMZN Mktp US*7Y42Q', vendor: 'Amazon', amountCents: 7600, suggestedCategoryName: 'Supplies', confidence: 0.55, daysAgo: 1 },
];

// ── categories (system-seeded, IRS Schedule E aligned) ───────────────────────
export const SEED_CATEGORIES: Array<{
  name: string;
  type: 'income' | 'expense';
  irsScheduleELine: string;
}> = [
  // Income lines come from the constants so the report service's Line 3 branch
  // and the seeded data can never drift (lib/schedule-e.ts).
  { name: 'Rent', type: 'income', irsScheduleELine: SCHEDULE_E_RENTS_LINE },
  { name: 'Late Fees', type: 'income', irsScheduleELine: SCHEDULE_E_RENTS_LINE },
  // "Other Income" is other RENTAL income (laundry, parking, pet rent) — still
  // Line 3. Receipts that aren't rental income at all get the category below.
  { name: 'Other Income', type: 'income', irsScheduleELine: SCHEDULE_E_RENTS_LINE },
  { name: NON_RENTAL_INCOME_CATEGORY, type: 'income', irsScheduleELine: NOT_ON_SCHEDULE_E },
  { name: 'Repairs', type: 'expense', irsScheduleELine: 'Line 14 – Repairs' },
  { name: 'Capital Improvements', type: 'expense', irsScheduleELine: 'Line 18 – Depreciation (capitalized)' },
  { name: 'Utilities', type: 'expense', irsScheduleELine: 'Line 17 – Utilities' },
  { name: 'Insurance', type: 'expense', irsScheduleELine: 'Line 9 – Insurance' },
  { name: 'Property Taxes', type: 'expense', irsScheduleELine: 'Line 16 – Taxes' },
  { name: 'Mortgage Interest', type: 'expense', irsScheduleELine: 'Line 12 – Mortgage interest' },
  { name: 'Landscaping', type: 'expense', irsScheduleELine: 'Line 7 – Cleaning and maintenance' },
  { name: 'Cleaning & Maintenance', type: 'expense', irsScheduleELine: 'Line 7 – Cleaning and maintenance' },
  { name: 'Supplies', type: 'expense', irsScheduleELine: 'Line 15 – Supplies' },
  { name: 'HOA Fees', type: 'expense', irsScheduleELine: 'Line 19 – Other' },
  { name: 'Property Management', type: 'expense', irsScheduleELine: 'Line 11 – Management fees' },
  { name: 'Legal & Professional', type: 'expense', irsScheduleELine: 'Line 10 – Legal and other professional fees' },
  { name: 'Travel', type: 'expense', irsScheduleELine: 'Line 6 – Auto and travel' },
];

// ── contractor directory (§10: 6 contractors + synthetic vendor history) ─────
// Contractor usage stats (jobsCount/avgCostCents/lastUsedAt) are DERIVED from
// confirmed expense transactions matched by vendor name (§4) — never stored.
export interface SeedContractorSpec {
  name: string;
  trade: string;
  rating: number;
  /** Free-text bare domain (no scheme); null exercises the no-website path.
   *  Cosmetic only — never affects the pinned derived stats. */
  website: string | null;
  /** Synthetic history txns (confirmed expense, Repairs, source 'manual',
   *  vendor = the contractor name), dated one per month backwards from
   *  contractorHistoryAnchor(). */
  historyAmountsCents: number[];
}

export const CONTRACTOR_COUNT = 6;

export const SEED_CONTRACTORS: SeedContractorSpec[] = [
  { name: 'Rivera Plumbing', trade: 'Plumbing', rating: 4.9, website: 'riveraplumbing.com', historyAmountsCents: Array(23).fill(21000) },
  // Name matches the existing M−1 "Summit Roofing" $1,200 roof repair in
  // TRAILING_EXTRA_EXPENSES — together: 4 jobs, avg exactly 115000c, lastUsed
  // in the previous month.
  { name: 'Summit Roofing', trade: 'Roofing', rating: 4.8, website: 'summitroofingco.com', historyAmountsCents: [115000, 115000, 110000] },
  { name: 'Diaz Painting', trade: 'Painting', rating: 4.7, website: 'diazpainting.com', historyAmountsCents: Array(9).fill(64000) },
  // Deliberately does NOT match the existing "Apex Handyman" vendor rows —
  // stats come only from the synthetic history.
  { name: 'Apex Services', trade: 'Handyman', rating: 4.7, website: null, historyAmountsCents: Array(5).fill(18000) },
  { name: 'QuickFix Home', trade: 'HVAC', rating: 4.4, website: null, historyAmountsCents: [18500] },
  // No synthetic history: stats derive entirely from the existing
  // "GreenScape Co." landscaping rows (6 trailing fixed + 1 current month).
  { name: 'GreenScape Co.', trade: 'Landscaping', rating: 4.6, website: 'greenscapeco.com', historyAmountsCents: [] },
];

/**
 * Anchor month for the synthetic contractor history: the earlier of
 * (start of month 7 full months ago) and (Dec 1 of the previous calendar
 * year). History txns go monthly BACKWARDS from here, so every one is both in
 * a prior calendar year AND ≥7 full months back — outside the pinned MTD /
 * trailing-6-month / current-tax-year figures and the insight-rule windows.
 */
export function contractorHistoryAnchor(now: Date = new Date()): Date {
  const sevenMonthsBack = monthStart(addMonthsToPeriod(currentPeriod(now), -7));
  const decPreviousYear = new Date(Date.UTC(now.getUTCFullYear() - 1, 11, 1));
  return sevenMonthsBack <= decPreviousYear ? sevenMonthsBack : decPreviousYear;
}

/** Derived stats each seeded contractor must show (asserted by seed + tests). */
export const CONTRACTOR_EXPECTED_STATS: Record<
  string,
  { jobsCount: number; avgCostCents: number | null }
> = {
  'Rivera Plumbing': { jobsCount: 23, avgCostCents: 21000 },
  'Summit Roofing': { jobsCount: 4, avgCostCents: 115000 }, // 340000 history + 120000 M−1 roof repair
  'Diaz Painting': { jobsCount: 9, avgCostCents: 64000 },
  'Apex Services': { jobsCount: 5, avgCostCents: 18000 },
  'QuickFix Home': { jobsCount: 1, avgCostCents: 18500 },
  'GreenScape Co.': { jobsCount: 7, avgCostCents: 31000 }, // 6 trailing + 1 current month, all 31000
};

// ── work orders (PLAN-MAINTENANCE §7: link EXISTING expense rows only — ZERO
// new Transaction rows, so every pinned money KPI above holds unchanged).
// Two completed orders link to a Rivera Plumbing job and the current-month
// GreenScape Co. grounds service already created above — costCents is derived
// at read time from those linked rows (work-order.service.ts), so pinning it
// here is just restating what's already on the ledger. quotedCents is set
// slightly off the derived actual in both directions so quoteVarianceCents
// demos as a real positive AND negative number. One open (unassigned, no
// linked cost — a bare reported issue) and one scheduled (contractor +
// scheduledFor) round out the four; neither touches the ledger at all.
export const WORK_ORDER_COUNT = 4;
export const WORK_ORDER_OPEN_COUNT = 1; // status === 'open' exactly (the scheduled one is a separate status)
export const WORK_ORDER_RIVERA_TITLE = 'Kitchen faucet leak repair';
export const WORK_ORDER_RIVERA_COST_CENTS = 21000; // the linked Rivera Plumbing job (SEED_CONTRACTORS history, 21000 each)
export const WORK_ORDER_RIVERA_QUOTED_CENTS = 19800; // quoted low — actual came in OVER quote (+1200)
export const WORK_ORDER_GREENSCAPE_TITLE = 'Spring grounds cleanup';
export const WORK_ORDER_GREENSCAPE_COST_CENTS = 31000; // the linked current-month GreenScape Co. row (CURRENT_MONTH_EXPENSES)
export const WORK_ORDER_GREENSCAPE_QUOTED_CENTS = 33000; // quoted high — actual came in UNDER quote (−2000)
/** Both linked completed work orders sit on Maple — sum of the two costs above. */
export const WORK_ORDER_MAPLE_COST_CENTS =
  WORK_ORDER_RIVERA_COST_CENTS + WORK_ORDER_GREENSCAPE_COST_CENTS;
export const WORK_ORDER_OPEN_TITLE = 'Garbage disposal jammed';
export const WORK_ORDER_SCHEDULED_TITLE = 'Furnace annual tune-up';

// ── seeded documents (names/types pinned; asserted by documents.test.ts) ─────
export const SEED_DOCUMENTS = {
  /** Attached to the first seeded property (SEED_PROPERTIES[0], 'maple'). */
  insurancePolicy: { name: 'Insurance policy — 2026.pdf', type: 'insurance' },
  /** Attached to the Okafor lease (esignEnvelopeId 'env_mock_seed_okafor'). */
  signedLease: { name: 'Signed lease agreement.pdf', type: 'lease' },
} as const;

// ── expected insight dedupeKeys for the current period ───────────────────────
export function expectedInsightDedupeKeys(period: string): {
  lateRent: string;
  expenseSpike: string;
  renewalWindow: string;
} {
  return {
    lateRent: `late_rent:${slugify(OKAFOR_NAME)}:${period}`,
    expenseSpike: `expense_spike:${slugify('Utilities')}:${slugify(BIRCH_ADDRESS)}:${period}`,
    renewalWindow: `renewal_window:${period}`,
  };
}

// ── Home mode (docs/PLAN-MYHOME.md §2) ──────────────────────────────────────
// The household category set every home space gets at creation, as rows owned
// by that home space (never system rows, so the rental side's category queries
// stay exactly as they were). No Schedule E line: none of this is rental
// income or a rental expense.
export const HOME_CATEGORIES: Array<{ name: string; type: 'income' | 'expense' }> = [
  { name: 'Mortgage Payment', type: 'expense' },
  { name: 'Mortgage Interest', type: 'expense' },
  { name: 'Property Tax', type: 'expense' },
  { name: 'Homeowners Insurance', type: 'expense' },
  { name: 'HOA Dues', type: 'expense' },
  { name: 'Utilities', type: 'expense' },
  { name: 'Internet & Phone', type: 'expense' },
  { name: 'Repairs & Maintenance', type: 'expense' },
  { name: 'Home Improvements', type: 'expense' },
  { name: 'Furnishings & Appliances', type: 'expense' },
  { name: 'Lawn & Garden', type: 'expense' },
  { name: 'Cleaning', type: 'expense' },
  { name: 'Security & Services', type: 'expense' },
  { name: 'Other Home Expense', type: 'expense' },
  { name: 'Refunds & Rebates', type: 'income' },
  { name: 'Other Home Income', type: 'income' },
];

/** Name every new home space starts with (editable later in Settings). */
export const HOME_SPACE_DEFAULT_NAME = 'My Home';

/** Account.email is unique, so a home space can't reuse its parent's address.
 *  `.invalid` is reserved and can never collide with a real one. */
export function homeSpaceEmail(parentAccountId: string): string {
  return `home+${parentAccountId}@spaces.hearth.invalid`;
}

// ── demo home space (PLAN-MYHOME sprint 1) ──────────────────────────────────
// The house the demo landlord lives in: one property, one mortgage, one
// owner valuation, all on the HOME SPACE's accountId — nothing here touches the
// rental account, so every rental figure pinned above is unaffected. Records,
// not money movement: no Transaction rows yet (household bills arrive with the
// Home dashboard sprint).
export const DEMO_HOME_ADDRESS = {
  addressLine1: '27 Birch Lane',
  city: 'Montclair',
  state: 'NJ',
  zip: '07042',
} as const;
export const DEMO_HOME_PURCHASE_CENTS = 61_500_000; // $615,000
export const DEMO_HOME_MORTGAGE_LENDER = 'Northside Home Loans';
export const DEMO_HOME_MORTGAGE_BALANCE_CENTS = 47_850_000; // $478,500 statement checkpoint
export const DEMO_HOME_MORTGAGE_ORIGINAL_CENTS = 49_200_000; // $492,000 (80% LTV)
export const DEMO_HOME_MORTGAGE_RATE_MILLI_PCT = 6125; // 6.125%
export const DEMO_HOME_VALUATION_CENTS = 64_000_000; // $640,000 owner estimate
