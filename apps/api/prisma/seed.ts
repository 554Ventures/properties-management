// Seed script (ARCHITECTURE §10). All dates are computed relative to the run
// date so the demo always looks current — re-running the seed refreshes the
// demo clock. Idempotent: wipes and recreates the demo account.
//
// Run: npm run db:seed -w apps/api
import { randomUUID } from 'node:crypto';
import { createStorageAdapter } from '../src/integrations/factory';
import {
  addDays,
  addMonthsToPeriod,
  currentPeriodInTz,
  localMidnightUtc,
  monthStart,
  monthStartInTz,
  periodOf,
  startOfDayInTz,
  trailingPeriods,
  wallClockParts,
} from '../src/lib/dates';
import { renderTextPdf } from '../src/lib/pdf';
import { prisma } from '../src/lib/prisma';
import { occurrenceOnOrBefore } from '../src/lib/recurrence';
import { slugify } from '../src/lib/strings';
import * as contractorService from '../src/services/contractor.service';
import { sanitizeFilename } from '../src/services/document.service';
import * as homeSpaceService from '../src/services/home-space.service';
import * as insightService from '../src/services/insight.service';
import * as mortgageService from '../src/services/mortgage.service';
import * as valuationService from '../src/services/valuation.service';
import * as workOrderService from '../src/services/work-order.service';
import {
  AVG_TRAILING_NET_CENTS,
  BALANCE_SHEET_PROPERTY_ASSETS_CENTS,
  BIRCH_UTILITIES_BY_MONTH_CENTS,
  COLLECTED_MTD_CENTS,
  CONTRACTOR_COUNT,
  CONTRACTOR_EXPECTED_STATS,
  CURRENT_MONTH_EXPENSES,
  contractorHistoryAnchor,
  DEMO_EMAIL,
  DEMO_GRACE_DAYS,
  DEMO_NAME,
  DEMO_TAX_RATE_PCT,
  DEMO_TIMEZONE,
  EXPENSES_MTD_CENTS,
  MAPLE_MORTGAGE_BALANCE_CENTS,
  MAPLE_MORTGAGE_LENDER,
  MAPLE_MORTGAGE_PAYMENT_CENTS,
  MAPLE_MORTGAGE_PAYMENT_DAY,
  MAPLE_MORTGAGE_PRINCIPAL_CENTS,
  MAPLE_VALUATION_CENTS,
  OKAFOR_DAYS_LATE,
  PARK_DAYS_LATE,
  PARK_NAME,
  PARK_COTENANT_NAME,
  PARK_SHARE_CENTS,
  OKAFOR_NAME,
  RENT_ROLL_CENTS,
  REVIEW_QUEUE_ITEMS,
  SEED_CATEGORIES,
  SEED_CONTRACTORS,
  SEED_DOCUMENTS,
  SEED_PROPERTIES,
  TOTAL_UNITS,
  TRAILING_EXPENSE_TOTALS_CENTS,
  TRAILING_EXTRA_EXPENSES,
  TRAILING_FIXED_EXPENSES,
  WORK_ORDER_COUNT,
  WORK_ORDER_GREENSCAPE_COST_CENTS,
  WORK_ORDER_GREENSCAPE_QUOTED_CENTS,
  WORK_ORDER_GREENSCAPE_TITLE,
  WORK_ORDER_OPEN_COUNT,
  WORK_ORDER_OPEN_TITLE,
  WORK_ORDER_RIVERA_COST_CENTS,
  WORK_ORDER_RIVERA_QUOTED_CENTS,
  WORK_ORDER_RIVERA_TITLE,
  WORK_ORDER_SCHEDULED_TITLE,
  expectedInsightDedupeKeys,
  type SeedExpenseSpec,
  DEMO_HOME_ADDRESS,
  DEMO_HOME_MORTGAGE_BALANCE_CENTS,
  DEMO_HOME_MORTGAGE_LENDER,
  DEMO_HOME_MORTGAGE_ORIGINAL_CENTS,
  DEMO_HOME_MORTGAGE_RATE_MILLI_PCT,
  DEMO_HOME_PURCHASE_CENTS,
  DEMO_HOME_VALUATION_CENTS,
} from './seed-constants';

function assertEq(actual: number, expected: number, label: string): void {
  if (actual !== expected) {
    throw new Error(`Seed self-check failed: ${label} — expected ${expected}, got ${actual}`);
  }
}

function minDate(a: Date, b: Date): Date {
  return a.getTime() <= b.getTime() ? a : b;
}

async function main(): Promise<void> {
  const now = new Date();
  // WS4: the demo account lives in DEMO_TIMEZONE (America/New_York), and every
  // service now buckets periods/KPIs/rent on that local calendar. The seed
  // pins its month-boundary + days-late math to the same tz so seeded dates
  // land in-month under the tz interpretation and all pinned constants survive
  // (NY local midnight of the 1st = 04/05:00 UTC on the 1st — still the 1st in
  // UTC too, so nothing straddles a boundary either way).
  const period = currentPeriodInTz(DEMO_TIMEZONE, now);
  const currentMonthStart = monthStartInTz(period, DEMO_TIMEZONE);
  const nowParts = wallClockParts(DEMO_TIMEZONE, now);

  // ── wipe (idempotent: cascade delete of the demo account + system categories)
  const existing = await prisma.account.findUnique({ where: { email: DEMO_EMAIL } });
  if (existing) await prisma.account.delete({ where: { id: existing.id } });
  await prisma.category.deleteMany({ where: { isSystem: true } });

  // ── account + categories
  const account = await prisma.account.create({
    data: {
      name: DEMO_NAME,
      email: DEMO_EMAIL,
      timezone: DEMO_TIMEZONE,
      taxRatePct: DEMO_TAX_RATE_PCT,
      graceDays: DEMO_GRACE_DAYS,
      homeEnabled: true,
    },
  });
  const categoryIds = new Map<string, string>();
  for (const c of SEED_CATEGORIES) {
    const row = await prisma.category.create({
      data: { name: c.name, type: c.type, irsScheduleELine: c.irsScheduleELine, isSystem: true },
    });
    categoryIds.set(c.name, row.id);
  }
  const categoryId = (name: string): string => {
    const id = categoryIds.get(name);
    if (!id) throw new Error(`seed: unknown category ${name}`);
    return id;
  };

  // ── properties / units / tenants / leases
  const propertyIdByKey = new Map<string, string>();
  interface SeededLease {
    leaseId: string;
    unitId: string;
    propertyId: string;
    tenantId: string;
    tenantName: string;
    rentCents: number;
    payment: 'online' | 'manual' | number;
  }
  const leases: SeededLease[] = [];

  for (const spec of SEED_PROPERTIES) {
    const property = await prisma.property.create({
      data: {
        accountId: account.id,
        addressLine1: spec.addressLine1,
        city: spec.city,
        state: spec.state,
        zip: spec.zip,
        acquisitionDate: new Date(Date.UTC(spec.acquisitionYear, 4, 15)),
        acquisitionCostCents: spec.acquisitionCostCents,
      },
    });
    propertyIdByKey.set(spec.key, property.id);

    for (const u of spec.units) {
      const unit = await prisma.unit.create({
        data: {
          propertyId: property.id,
          label: u.label,
          bedrooms: u.bedrooms,
          bathrooms: u.bathrooms,
          marketRentCents: u.marketRentCents,
        },
      });
      const tenant = await prisma.tenant.create({
        data: { accountId: account.id, fullName: u.tenantName, email: u.tenantEmail },
      });
      const startDate = monthStartInTz(addMonthsToPeriod(period, -u.leaseStartMonthsAgo), DEMO_TIMEZONE);
      const lease = await prisma.lease.create({
        data: {
          unitId: unit.id,
          rentCents: u.rentCents,
          dueDay: 1,
          startDate,
          endDate: addDays(startOfDayInTz(now, DEMO_TIMEZONE), u.leaseEndDaysFromToday),
          status: 'active',
          ...(u.esignSigned
            ? { esignEnvelopeId: 'env_mock_seed_okafor', esignStatus: 'signed' }
            : {}),
          leaseTenants: { create: [{ tenantId: tenant.id, isPrimary: true }] },
        },
      });
      leases.push({
        leaseId: lease.id,
        unitId: unit.id,
        propertyId: property.id,
        tenantId: tenant.id,
        tenantName: u.tenantName,
        rentCents: u.rentCents,
        payment: u.payment,
      });
    }
  }
  assertEq(leases.length, TOTAL_UNITS, 'unit count');
  assertEq(
    leases.reduce((s, l) => s + l.rentCents, 0),
    RENT_ROLL_CENTS,
    'rent roll',
  );

  // Co-tenant fixture (plan §C4): Park's lease is shared, half the rent each.
  // Park stays primary (tenantName-keyed derivations unchanged); no KPI moves.
  const parkLease = leases.find((l) => l.tenantName === PARK_NAME);
  if (!parkLease) throw new Error('seed: Park lease missing for co-tenant fixture');
  const cotenant = await prisma.tenant.create({
    data: {
      accountId: account.id,
      fullName: PARK_COTENANT_NAME,
      email: `${slugify(PARK_COTENANT_NAME)}@example.com`,
    },
  });
  await prisma.leaseTenant.create({
    data: {
      leaseId: parkLease.leaseId,
      tenantId: cotenant.id,
      isPrimary: false,
      shareCents: PARK_SHARE_CENTS,
    },
  });
  await prisma.leaseTenant.updateMany({
    where: { leaseId: parkLease.leaseId, isPrimary: true },
    data: { shareCents: PARK_SHARE_CENTS },
  });

  // ── financing & value: one mortgage + one valuation, both on Maple.
  // Dated at the start of month M−6 (relative like every other seeded date, so
  // the demo clock stays current) — strictly in the past, so the checkpoint and
  // the valuation are visible to any report range and to the property hub.
  // Neither row moves money: no Transaction is created here, which is what
  // keeps every pinned KPI above intact.
  const mapleSpec = SEED_PROPERTIES[0]!;
  const maplePropertyId = propertyIdByKey.get(mapleSpec.key);
  if (!maplePropertyId) throw new Error('seed: Maple property missing for the equity fixture');
  const equityAsOf = monthStartInTz(addMonthsToPeriod(period, -6), DEMO_TIMEZONE);
  const mapleMortgage = await prisma.mortgage.create({
    data: {
      accountId: account.id,
      propertyId: maplePropertyId,
      lender: MAPLE_MORTGAGE_LENDER,
      balanceCents: MAPLE_MORTGAGE_BALANCE_CENTS,
      balanceAsOfDate: equityAsOf,
      startDate: new Date(Date.UTC(mapleSpec.acquisitionYear, 4, 15)),
      interestRateMilliPct: 6375, // 6.375% — display-only in v1
      escrowNote: 'Taxes and insurance are escrowed with the monthly payment.',
    },
  });
  await prisma.propertyValuation.create({
    data: {
      accountId: account.id,
      propertyId: maplePropertyId,
      valueCents: MAPLE_VALUATION_CENTS,
      asOfDate: equityAsOf,
      source: 'owner_estimate',
      notes: 'Owner estimate based on nearby sales.',
    },
  });

  // ── the Maple mortgage payment as a standing instruction (Phase 2b).
  // Written straight to the DB rather than through recurring.service: `create`
  // drafts the occurrence that is already due (decision D2), and that row would
  // land in the review queue and move REVIEW_QUEUE_ITEMS + the pending-review
  // insight, both pinned. So `lastDraftedOccurrence` is stamped here at the
  // occurrence due right now — the nightly sweep, and any test that runs it,
  // has nothing to draft until next month's 5th. No Transaction is created: the
  // template is an expectation, and the money KPIs stay exactly where they are.
  //
  // The anchor is built the way the service persists one — local midnight of
  // the chosen day in the account's timezone — so the demo template means "the
  // 5th" on the landlord's calendar, not 05:00 the night before somewhere else.
  const anchorMonth = wallClockParts(DEMO_TIMEZONE, equityAsOf);
  const paymentAnchor = localMidnightUtc(
    anchorMonth.year,
    anchorMonth.month,
    MAPLE_MORTGAGE_PAYMENT_DAY,
    DEMO_TIMEZONE,
  );
  const stampedOccurrence = occurrenceOnOrBefore(paymentAnchor, 'monthly', now, DEMO_TIMEZONE);
  if (!stampedOccurrence) {
    throw new Error('seed: the mortgage payment template has no due occurrence to stamp');
  }
  await prisma.recurringTemplate.create({
    data: {
      accountId: account.id,
      description: `Mortgage payment — ${mapleSpec.addressLine1}`,
      vendor: MAPLE_MORTGAGE_LENDER,
      propertyId: maplePropertyId,
      categoryId: categoryId('Mortgage Interest'),
      type: 'expense',
      amountCents: MAPLE_MORTGAGE_PAYMENT_CENTS,
      cadence: 'monthly',
      anchorDate: paymentAnchor,
      // The breakdown the landlord entered once, stamped onto every row this
      // template drafts (§3): $660 principal, $3,200 interest.
      mortgageId: mapleMortgage.id,
      principalCents: MAPLE_MORTGAGE_PRINCIPAL_CENTS,
      lastDraftedOccurrence: stampedOccurrence,
    },
  });

  const createExpense = async (spec: SeedExpenseSpec, base: Date, amountOverride?: number) => {
    const date = minDate(addDays(base, spec.day - 1), now);
    await prisma.transaction.create({
      data: {
        accountId: account.id,
        propertyId: spec.propertyKey ? (propertyIdByKey.get(spec.propertyKey) ?? null) : null,
        categoryId: categoryId(spec.categoryName),
        date,
        amountCents: amountOverride ?? spec.amountCents,
        type: 'expense',
        description: spec.description,
        vendor: spec.vendor,
        source: 'manual',
        status: 'confirmed',
      },
    });
  };

  const createPaidRent = async (
    lease: SeededLease,
    p: string,
    dueDate: Date,
    paidAt: Date,
    method: 'online' | 'manual',
  ) => {
    const txn = await prisma.transaction.create({
      data: {
        accountId: account.id,
        propertyId: lease.propertyId,
        unitId: lease.unitId,
        categoryId: categoryId('Rent'),
        date: paidAt,
        amountCents: lease.rentCents,
        type: 'income',
        description: `Rent — ${lease.tenantName} — ${p}`,
        source: 'manual',
        status: 'confirmed',
      },
    });
    await prisma.rentPayment.create({
      data: {
        leaseId: lease.leaseId,
        period: p,
        dueDate,
        amountCents: lease.rentCents,
        paidCents: lease.rentCents, // paid in full — deposits sum to the charge
        method,
        status: 'paid',
        paidAt,
        externalRef: method === 'online' ? `pi_mock_seed_${lease.leaseId.slice(-6)}_${p}` : null,
        transactionId: txn.id,
        deposits: {
          create: { transactionId: txn.id, amountCents: lease.rentCents, method, paidAt },
        },
      },
    });
  };

  // ── contractor directory: 6 contractors + synthetic vendor history (§10).
  // History txns run monthly BACKWARDS from contractorHistoryAnchor(now), so
  // every one is in a prior calendar year AND ≥7 full months back — the pinned
  // MTD / trailing-6-month / tax-target figures and insight rules never see
  // them. "Summit Roofing" and "GreenScape Co." deliberately match existing
  // vendor rows (M−1 roof repair; monthly grounds service) so their derived
  // stats blend both; the existing "Apex Handyman" vendor deliberately does
  // NOT match the "Apex Services" contractor.
  const contractorAnchorPeriod = periodOf(contractorHistoryAnchor(now));
  for (const spec of SEED_CONTRACTORS) {
    await prisma.contractor.create({
      data: {
        accountId: account.id,
        name: spec.name,
        trade: spec.trade,
        rating: spec.rating,
        website: spec.website,
      },
    });
    for (let i = 0; i < spec.historyAmountsCents.length; i++) {
      await prisma.transaction.create({
        data: {
          accountId: account.id,
          categoryId: categoryId('Repairs'),
          date: addDays(monthStart(addMonthsToPeriod(contractorAnchorPeriod, -i)), 14),
          amountCents: spec.historyAmountsCents[i] as number,
          type: 'expense',
          description: `${spec.trade} work — ${spec.name}`,
          vendor: spec.name,
          source: 'manual',
          status: 'confirmed',
        },
      });
    }
  }

  // ── trailing 6 full months: full rent roll paid + pinned expense totals
  const trailing = trailingPeriods(period, 7).slice(0, 6); // M−6 … M−1
  for (let i = 0; i < trailing.length; i++) {
    const p = trailing[i] as string;
    const mStart = monthStartInTz(p, DEMO_TIMEZONE);
    for (let j = 0; j < leases.length; j++) {
      const lease = leases[j] as SeededLease;
      const method = lease.payment === 'manual' ? 'manual' : 'online';
      const paidAt = new Date(addDays(mStart, 1).getTime() + j * 3_600_000);
      await createPaidRent(lease, p, mStart, paidAt, method);
    }
    for (const spec of TRAILING_FIXED_EXPENSES) await createExpense(spec, mStart);
    await createExpense(
      {
        categoryName: 'Utilities',
        amountCents: BIRCH_UTILITIES_BY_MONTH_CENTS[i] as number,
        vendor: 'City of Springfield Utilities',
        description: 'Water & electric service',
        propertyKey: 'birch',
        day: 9,
      },
      mStart,
    );
    for (const spec of TRAILING_EXTRA_EXPENSES[i] as SeedExpenseSpec[]) {
      await createExpense(spec, mStart);
    }
  }

  // ── current month: 12 paid (first 2 days; 9 online / 3 manual) + 2 late
  let paidIndex = 0;
  for (const lease of leases) {
    if (typeof lease.payment === 'number') {
      // Late rows get their dueDate pinned to N local days before today so
      // "days late" is exact under the tz-aware tracker regardless of run date
      // (§10, WS4): local midnight of (today − N) in DEMO_TIMEZONE. Building it
      // from the local calendar date (not `now − N×24h`) keeps it robust across
      // DST — calendarDaysBetweenInTz(dueDate, today) then reads exactly N.
      await prisma.rentPayment.create({
        data: {
          leaseId: lease.leaseId,
          period,
          dueDate: localMidnightUtc(
            nowParts.year,
            nowParts.month,
            nowParts.day - lease.payment,
            DEMO_TIMEZONE,
          ),
          amountCents: lease.rentCents,
          status: 'due',
        },
      });
      continue;
    }
    const paidAt = minDate(
      new Date(addDays(currentMonthStart, paidIndex % 2).getTime() + 9 * 3_600_000),
      now,
    );
    await createPaidRent(lease, period, currentMonthStart, paidAt, lease.payment);
    paidIndex++;
  }

  // ── current-month expenses ($3,110 itemized)
  for (const spec of CURRENT_MONTH_EXPENSES) await createExpense(spec, currentMonthStart);

  // ── review queue: 3 pending bank transactions in the last 5 days
  for (const item of REVIEW_QUEUE_ITEMS) {
    await prisma.transaction.create({
      data: {
        accountId: account.id,
        date: addDays(now, -item.daysAgo),
        amountCents: item.amountCents,
        type: 'expense',
        description: item.description,
        vendor: item.vendor,
        source: 'bank',
        status: 'pending_review',
        aiSuggestedCategoryId: categoryId(item.suggestedCategoryName),
        aiConfidence: item.confidence,
      },
    });
  }

  // ── integrations (4 mock rows)
  for (const [type, name] of [
    ['plaid', 'Plaid (bank import)'],
    ['stripe', 'Stripe (rent payments)'],
    ['docusign', 'Docusign (e-sign)'],
    ['email', 'Email (reminders & reports)'],
  ] as const) {
    await prisma.integration.create({
      data: { accountId: account.id, type, name, status: 'mock', scopesJson: '[]' },
    });
  }

  // ── documents (2 placeholder PDFs through the storage adapter)
  // Wiping the account cascade-deletes the Document rows, but storage keys
  // embed each row's cuid (new every seed) — so old mock files accumulate in
  // uploads/ across re-seeds. Harmless (gitignored locally; x-upsert covers
  // real Supabase overwrites) — never a re-run failure.
  const storage = createStorageAdapter();
  const createSeedDocument = async (
    spec: { name: string; type: string },
    entityType: string,
    entityId: string,
  ) => {
    const bytes = renderTextPdf(spec.name, [`Seed document — attached to ${entityType}.`]);
    const row = await prisma.document.create({
      data: {
        accountId: account.id,
        entityType,
        entityId,
        type: spec.type,
        name: spec.name,
        // Placeholder unique key first — the real key embeds the row's cuid.
        storageKey: `pending/${randomUUID()}`,
        mimeType: 'application/pdf',
        sizeBytes: bytes.length,
        uploadedByActor: 'user', // seed data represents the demo user's uploads
      },
    });
    const storageKey = `${account.id}/${row.id}/${sanitizeFilename(spec.name)}`;
    await prisma.document.update({ where: { id: row.id }, data: { storageKey } });
    await storage.put(storageKey, bytes, 'application/pdf');
  };
  const firstPropertyId = propertyIdByKey.get(SEED_PROPERTIES[0]!.key);
  if (!firstPropertyId) throw new Error('seed: first property missing');
  await createSeedDocument(SEED_DOCUMENTS.insurancePolicy, 'property', firstPropertyId);
  const okaforLease = leases.find((l) => l.tenantName === OKAFOR_NAME);
  if (!okaforLease) throw new Error('seed: Okafor lease missing');
  await createSeedDocument(SEED_DOCUMENTS.signedLease, 'lease', okaforLease.leaseId);

  // ── contractor links: adopt vendor-matched rows now the whole ledger exists.
  // Seed writes transactions with raw prisma creates (no write-time matching),
  // so run the same adoption the directory uses in production — this is what
  // links Summit Roofing's M−1 roof repair and GreenScape's grounds rows, and
  // deliberately leaves "Apex Handyman" unlinked (no name match). Must run
  // before insight generation (contractor_cost_spike derives from the links).
  const seededContractors = await prisma.contractor.findMany({ where: { accountId: account.id } });
  for (const c of seededContractors) {
    await contractorService.adoptMatchingTransactions(account.id, c.id);
  }

  // ── work orders (PLAN-MAINTENANCE §7 seed): link to EXISTING expense rows
  // only — ZERO new Transaction rows, so every pinned money KPI above holds
  // unchanged. `costCents` is derived at read time from `Transaction.workOrderId`
  // (work-order.service.ts), so setting that column on a row already in the
  // ledger is the entire seam. Contractor jobsCount/avgCostCents/lastUsedAt
  // derive from `Transaction.contractorId`, never `workOrderId` (ARCHITECTURE
  // §4) — this never touches contractorId, so the CONTRACTOR_EXPECTED_STATS
  // check above (which reruns after this block, at the bottom) still holds.
  const calendarDate = (d: Date): string => {
    const p = wallClockParts(DEMO_TIMEZONE, d);
    return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
  };
  const mapleUnitLease = leases.find((l) => l.propertyId === maplePropertyId);
  if (!mapleUnitLease) throw new Error('seed: Maple unit missing for the work-order fixture');
  const oakUnitLease = leases.find((l) => l.tenantName === 'K. Whitfield');
  if (!oakUnitLease) throw new Error('seed: Oak Unit A lease missing for the work-order fixture');
  const pinePropertyId = propertyIdByKey.get('pine');
  if (!pinePropertyId) throw new Error('seed: Pine property missing for the work-order fixture');
  const riveraContractor = seededContractors.find((c) => c.name === 'Rivera Plumbing');
  const greenscapeContractor = seededContractors.find((c) => c.name === 'GreenScape Co.');
  const quickfixContractor = seededContractors.find((c) => c.name === 'QuickFix Home');
  if (!riveraContractor || !greenscapeContractor || !quickfixContractor) {
    throw new Error('seed: expected contractors missing for the work-order fixture');
  }

  // Completed #1: linked to Rivera Plumbing's most recent job (unit-level —
  // the unitId coverage this fixture calls for). Quoted low, so the derived
  // actual lands OVER quote (a positive quoteVarianceCents).
  const riveraJob = await prisma.transaction.findFirst({
    where: { accountId: account.id, vendor: 'Rivera Plumbing' },
    orderBy: { date: 'desc' },
  });
  if (!riveraJob) throw new Error('seed: Rivera Plumbing job missing for the work-order fixture');
  const woRivera = await prisma.workOrder.create({
    data: {
      accountId: account.id,
      propertyId: mapleUnitLease.propertyId,
      unitId: mapleUnitLease.unitId,
      title: WORK_ORDER_RIVERA_TITLE,
      description: 'Slow drip under the kitchen sink; tenant reported pooling water.',
      status: 'completed',
      priority: 'normal',
      contractorId: riveraContractor.id,
      reportedOn: calendarDate(addDays(riveraJob.date, -3)),
      completedOn: calendarDate(riveraJob.date),
      quotedCents: WORK_ORDER_RIVERA_QUOTED_CENTS,
      source: 'landlord',
    },
  });
  await prisma.transaction.update({ where: { id: riveraJob.id }, data: { workOrderId: woRivera.id } });

  // Completed #2: linked to the current month's GreenScape Co. grounds
  // service (property-level — unitId null, the other shape this fixture
  // calls for). Quoted high, so the derived actual lands UNDER quote.
  const greenscapeJob = await prisma.transaction.findFirst({
    where: { accountId: account.id, vendor: 'GreenScape Co.', propertyId: maplePropertyId },
  });
  if (!greenscapeJob) {
    throw new Error('seed: GreenScape Co. current-month job missing for the work-order fixture');
  }
  const woGreenscape = await prisma.workOrder.create({
    data: {
      accountId: account.id,
      propertyId: maplePropertyId,
      unitId: null,
      title: WORK_ORDER_GREENSCAPE_TITLE,
      description: 'Bed edging, mulch refresh, and irrigation check ahead of the season.',
      status: 'completed',
      priority: 'low',
      contractorId: greenscapeContractor.id,
      reportedOn: calendarDate(addDays(greenscapeJob.date, -2)),
      completedOn: calendarDate(greenscapeJob.date),
      quotedCents: WORK_ORDER_GREENSCAPE_QUOTED_CENTS,
      source: 'landlord',
    },
  });
  await prisma.transaction.update({ where: { id: greenscapeJob.id }, data: { workOrderId: woGreenscape.id } });

  // Open, unassigned, no linked cost: a tenant-reported issue, recent and
  // non-emergency so it can't trip any future staleness/emergency insight
  // rule on demo data (PLAN-MAINTENANCE §7 trap).
  const woOpen = await prisma.workOrder.create({
    data: {
      accountId: account.id,
      propertyId: oakUnitLease.propertyId,
      unitId: oakUnitLease.unitId,
      title: WORK_ORDER_OPEN_TITLE,
      description: 'Tenant reports the disposal hums but does not spin; sink is backing up.',
      status: 'open',
      priority: 'normal',
      contractorId: null,
      reportedOn: calendarDate(addDays(now, -2)),
      source: 'landlord',
      tenantId: oakUnitLease.tenantId,
    },
  });

  // Scheduled, with a contractor + scheduledFor: exercises the assignment +
  // scheduling path (property-level).
  const woScheduled = await prisma.workOrder.create({
    data: {
      accountId: account.id,
      propertyId: pinePropertyId,
      unitId: null,
      title: WORK_ORDER_SCHEDULED_TITLE,
      description: 'Seasonal inspection and filter service ahead of heating season.',
      status: 'scheduled',
      priority: 'low',
      contractorId: quickfixContractor.id,
      reportedOn: calendarDate(addDays(now, -4)),
      scheduledFor: calendarDate(addDays(now, 9)),
      source: 'landlord',
    },
  });

  // ── insights (via the real rules) + last month's monthly review
  const created = await insightService.generateInsights(account.id);
  await insightService.generateMonthlyReview(account.id, addMonthsToPeriod(period, -1));

  // ── self-checks against the pinned constants ────────────────────────────────
  const sums = async (from: Date, to: Date) => {
    const grouped = await prisma.transaction.groupBy({
      by: ['type'],
      where: { accountId: account.id, status: 'confirmed', date: { gte: from, lt: to } },
      _sum: { amountCents: true },
    });
    return {
      income: grouped.find((g) => g.type === 'income')?._sum.amountCents ?? 0,
      expense: grouped.find((g) => g.type === 'expense')?._sum.amountCents ?? 0,
    };
  };
  const mtd = await sums(currentMonthStart, addDays(now, 1));
  assertEq(mtd.income, COLLECTED_MTD_CENTS, 'collected MTD');
  assertEq(mtd.expense, EXPENSES_MTD_CENTS, 'expenses MTD');
  let trailingNet = 0;
  for (let i = 0; i < trailing.length; i++) {
    const p = trailing[i] as string;
    const m = await sums(
      monthStartInTz(p, DEMO_TIMEZONE),
      monthStartInTz(addMonthsToPeriod(p, 1), DEMO_TIMEZONE),
    );
    assertEq(m.expense, TRAILING_EXPENSE_TOTALS_CENTS[i] as number, `expenses ${p}`);
    assertEq(m.income, RENT_ROLL_CENTS, `income ${p}`);
    trailingNet += m.income - m.expense;
  }
  assertEq(Math.round(trailingNet / 6), AVG_TRAILING_NET_CENTS, 'avg trailing net');
  // Financing & value: the derived figures must equal the pins — a future
  // principal-bearing transaction would move currentBalanceCents and fail here
  // rather than silently drifting the demo balance sheet.
  const mapleMortgages = await mortgageService.listForProperty(account.id, maplePropertyId);
  assertEq(mapleMortgages.length, 1, 'Maple mortgage count');
  assertEq(
    mapleMortgages[0]!.currentBalanceCents,
    MAPLE_MORTGAGE_BALANCE_CENTS,
    'Maple mortgage current balance',
  );
  // The standing instruction must have drafted NOTHING (it is stamped at the
  // occurrence due now): the review queue is still exactly REVIEW_QUEUE_ITEMS,
  // which the pending-review insight below counts on.
  assertEq(
    await prisma.transaction.count({
      where: { accountId: account.id, status: 'pending_review' },
    }),
    REVIEW_QUEUE_ITEMS.length,
    'pending review rows',
  );
  const mapleValuation = await valuationService.latestForProperty(account.id, maplePropertyId);
  assertEq(mapleValuation?.valueCents ?? -1, MAPLE_VALUATION_CENTS, 'Maple latest valuation');
  assertEq(
    SEED_PROPERTIES.reduce((s, p) => s + p.acquisitionCostCents, 0) -
      mapleSpec.acquisitionCostCents +
      MAPLE_VALUATION_CENTS,
    BALANCE_SHEET_PROPERTY_ASSETS_CENTS,
    'balance-sheet property assets',
  );

  const contractorRows = await contractorService.list(account.id);
  assertEq(contractorRows.length, CONTRACTOR_COUNT, 'contractor count');
  for (const row of contractorRows) {
    const expected = CONTRACTOR_EXPECTED_STATS[row.name];
    if (!expected) throw new Error(`Seed self-check failed: unexpected contractor ${row.name}`);
    assertEq(row.jobsCount, expected.jobsCount, `${row.name} jobsCount`);
    assertEq(row.avgCostCents ?? -1, expected.avgCostCents ?? -1, `${row.name} avgCostCents`);
  }
  // Work orders: costCents/quoteVarianceCents must equal what's actually on
  // the linked ledger rows (never a stored figure — work-order.service.ts
  // derives it fresh), and linking must not have moved a single contractor
  // stat asserted just above.
  const workOrders = await workOrderService.list(account.id, { includeArchived: true });
  assertEq(workOrders.length, WORK_ORDER_COUNT, 'work order count');
  assertEq(
    workOrders.filter((w) => w.status === 'open').length,
    WORK_ORDER_OPEN_COUNT,
    'open work order count',
  );
  const riveraRow = workOrders.find((w) => w.id === woRivera.id);
  if (!riveraRow) throw new Error('Seed self-check failed: Rivera work order missing from list()');
  assertEq(riveraRow.costCents, WORK_ORDER_RIVERA_COST_CENTS, 'Rivera work order costCents');
  assertEq(
    riveraRow.quoteVarianceCents ?? -999999,
    WORK_ORDER_RIVERA_COST_CENTS - WORK_ORDER_RIVERA_QUOTED_CENTS,
    'Rivera work order quoteVarianceCents',
  );
  const greenscapeRow = workOrders.find((w) => w.id === woGreenscape.id);
  if (!greenscapeRow) throw new Error('Seed self-check failed: GreenScape work order missing from list()');
  assertEq(greenscapeRow.costCents, WORK_ORDER_GREENSCAPE_COST_CENTS, 'GreenScape work order costCents');
  assertEq(
    greenscapeRow.quoteVarianceCents ?? -999999,
    WORK_ORDER_GREENSCAPE_COST_CENTS - WORK_ORDER_GREENSCAPE_QUOTED_CENTS,
    'GreenScape work order quoteVarianceCents',
  );
  const openRow = workOrders.find((w) => w.id === woOpen.id);
  if (!openRow) throw new Error('Seed self-check failed: open work order missing from list()');
  assertEq(openRow.costCents, 0, 'open work order costCents');
  const scheduledRow = workOrders.find((w) => w.id === woScheduled.id);
  if (!scheduledRow || scheduledRow.status !== 'scheduled' || !scheduledRow.scheduledFor) {
    throw new Error('Seed self-check failed: scheduled work order missing scheduledFor');
  }
  const keys = expectedInsightDedupeKeys(period);
  for (const key of Object.values(keys)) {
    const found = created.find((c) => c.dedupeKey === key);
    if (!found) throw new Error(`Seed self-check failed: expected insight ${key} was not generated`);
  }
  // The 4th insight is the review-queue card for REVIEW_QUEUE_ITEMS; its
  // dedupeKey carries the newest pending transaction's generated id, so only
  // the prefix is assertable.
  const reviewInsight = created.find((c) =>
    c.dedupeKey.startsWith('transactions_pending_review:'),
  );
  const expectedReviewTitle = `${REVIEW_QUEUE_ITEMS.length} imported transactions are waiting for review`;
  if (!reviewInsight || reviewInsight.title !== expectedReviewTitle) {
    throw new Error(
      `Seed self-check failed: expected review-queue insight titled "${expectedReviewTitle}", got ${reviewInsight ? `"${reviewInsight.title}"` : 'none'}`,
    );
  }
  if (created.length !== 4) {
    throw new Error(
      `Seed self-check failed: expected exactly 4 insights, got ${created.length}: ${created.map((c) => c.dedupeKey).join(', ')}`,
    );
  }

  // ── the demo home space (PLAN-MYHOME sprint 1): the house the demo
  // landlord lives in, so demo mode can exercise Home mode. Created AFTER the
  // rental self-checks and entirely on its own accountId.
  const { homeSpace } = await homeSpaceService.createHomeSpace(account.id, null, 'system');
  const homeAsOf = monthStartInTz(addMonthsToPeriod(period, -2), DEMO_TIMEZONE);
  const homeProperty = await prisma.property.create({
    data: {
      accountId: homeSpace.id,
      nickname: 'Our house',
      ...DEMO_HOME_ADDRESS,
      acquisitionDate: new Date(Date.UTC(nowParts.year - 1, 5, 20)),
      acquisitionCostCents: DEMO_HOME_PURCHASE_CENTS,
    },
  });
  await prisma.mortgage.create({
    data: {
      accountId: homeSpace.id,
      propertyId: homeProperty.id,
      lender: DEMO_HOME_MORTGAGE_LENDER,
      balanceCents: DEMO_HOME_MORTGAGE_BALANCE_CENTS,
      balanceAsOfDate: homeAsOf,
      originalPrincipalCents: DEMO_HOME_MORTGAGE_ORIGINAL_CENTS,
      startDate: new Date(Date.UTC(nowParts.year - 1, 5, 20)),
      interestRateMilliPct: DEMO_HOME_MORTGAGE_RATE_MILLI_PCT,
      escrowNote: 'Property tax and homeowners insurance are escrowed.',
    },
  });
  await prisma.propertyValuation.create({
    data: {
      accountId: homeSpace.id,
      propertyId: homeProperty.id,
      valueCents: DEMO_HOME_VALUATION_CENTS,
      asOfDate: homeAsOf,
      source: 'owner_estimate',
      notes: 'Owner estimate from recent sales on the street.',
    },
  });
  assertEq(
    await prisma.property.count({ where: { accountId: account.id } }),
    SEED_PROPERTIES.length,
    'rental property count after the home space',
  );

  console.log(
    `Seeded demo account ${DEMO_EMAIL}: ${SEED_PROPERTIES.length} properties, ${TOTAL_UNITS} units, ` +
      `period ${period} (Okafor ${OKAFOR_DAYS_LATE}d late, Park ${PARK_DAYS_LATE}d late), 4 insights, 1 monthly review, ` +
      `1 mortgage + 1 valuation + 1 recurring payment template (stamped ${stampedOccurrence}) on ${mapleSpec.addressLine1}. Home space: ${DEMO_HOME_ADDRESS.addressLine1} with 1 mortgage + 1 valuation.`,
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
