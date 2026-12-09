// TanStack Query hooks — one per ARCHITECTURE §3 endpoint the web app
// consumes. All shapes come from @hearth/shared; nothing is redeclared here.
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type {
  AcceptRenewalInput,
  AccountSettings,
  ActivityItem,
  AddLeaseTenantInput,
  ApplyLateFeeInput,
  AttributeRentDepositInput,
  BankAccount,
  BankAccountList,
  BankAccountSide,
  BankDiscrepancyListResponse,
  BankDiscrepancyResolution,
  BankInboxResponse,
  Category,
  CreateCategoryInput,
  ConfirmAllReviewResponse,
  ConfirmTransactionInput,
  Contractor,
  CurrentUser,
  ContractorDetailResponse,
  ContractorListRow,
  CreateContractorInput,
  CreateFeedbackInput,
  CreateLeaseInput,
  CreatePropertyInput,
  CreateTenantInput,
  CreateTransactionInput,
  CreateTransactionResponse,
  CreateUnitInput,
  DashboardKpisResponse,
  DismissAllReviewResponse,
  Document,
  DocumentEntityType,
  DocumentListQuery,
  DocumentListResponse,
  EsignEnvelopeResponse,
  ExpenseBreakdownResponse,
  Feedback,
  GenerateReportInput,
  HomeProfile,
  HomeProfileInput,
  HomeProfileStatus,
  HomeSpace,
  HomeSpaceStatus,
  HomeSummary,
  ImportTransactionsResponse,
  IncomeExpenseSeriesResponse,
  Insight,
  InviteMemberInput,
  PendingInvite,
  InsightScope,
  InsightStatus,
  Integration,
  IntegrationType,
  Lease,
  LeaseDetailResponse,
  LeaseWithContext,
  LinkTokenResponse,
  LogContractorJobInput,
  LogContractorJobResponse,
  Mortgage,
  CreateMortgageInput,
  UpdateMortgageInput,
  MoveTransactionResponse,
  NotificationPrefs,
  OnboardingState,
  OpenRentChargesResponse,
  Property,
  PropertyDetailResponse,
  PropertyValuation,
  CreatePropertyValuationInput,
  PushDevice,
  PropertyNoiResponse,
  PropertyWithStats,
  ReceiptScanResponse,
  RecordRentPaymentInput,
  RecurringTemplate,
  RecurringTemplateListResponse,
  CreateRecurringTemplateInput,
  UpdateRecurringTemplateInput,
  RentPayment,
  RentTrackerResponse,
  UnlinkedRentDepositsResponse,
  RenewalDraftResponse,
  Report,
  ReportDetailResponse,
  ReportType,
  ReportTypeInfo,
  ReviewQueueFilter,
  ReviewQueueResponse,
  RouteBankInboxItemInput,
  RouteBankInboxItemResponse,
  SendRemindersInput,
  SendRemindersResponse,
  StripeFcSessionResponse,
  TeamResponse,
  Tenant,
  TenantDetailResponse,
  TenantListRow,
  Transaction,
  TransactionListQuery,
  TransactionListResponse,
  Unit,
  UnitDetailResponse,
  UpdateAccountSettingsInput,
  UpdateContractorInput,
  UpdateDocumentInput,
  UpdateLeaseInput,
  UpdateMemberInput,
  UpdateOnboardingInput,
  UpdatePropertyInput,
  UpdateTenantInput,
  UpdateTransactionInput,
  UpdateUnitInput,
  CreateWorkOrderInput,
  UpdateWorkOrderInput,
  WorkOrderDetailResponse,
  WorkOrderFilter,
  WorkOrderListRow,
} from '@hearth/shared';
import { OnboardingStepIdSchema } from '@hearth/shared';
import { useAccountMode } from '../state/accountMode';
import { api, toQuery } from './client';

export type {
  Contractor,
  ContractorDetailResponse,
  ContractorListRow,
  CreateContractorInput,
  UpdateContractorInput,
};

const STALE_SHORT = 30_000; // live financial data
const STALE_LONG = 5 * 60_000; // near-static reference data

// ---------------------------------------------------------------- dashboard

export function useDashboardKpis() {
  return useQuery({
    queryKey: ['dashboard', 'kpis'],
    queryFn: () => api.get<DashboardKpisResponse>('/dashboard/kpis'),
    staleTime: STALE_SHORT,
  });
}

export function useCashflowSeries(months = 6) {
  return useQuery({
    queryKey: ['dashboard', 'cashflow-series', months],
    queryFn: () =>
      api.get<IncomeExpenseSeriesResponse>(`/dashboard/cashflow-series${toQuery({ months })}`),
    staleTime: STALE_SHORT,
  });
}

export function useExpenseBreakdown() {
  return useQuery({
    queryKey: ['dashboard', 'expense-breakdown'],
    queryFn: () => api.get<ExpenseBreakdownResponse>('/dashboard/expense-breakdown'),
    staleTime: STALE_SHORT,
  });
}

export function useNoiByProperty() {
  return useQuery({
    queryKey: ['dashboard', 'noi-by-property'],
    queryFn: () => api.get<PropertyNoiResponse>('/dashboard/noi-by-property'),
    staleTime: STALE_SHORT,
  });
}

export function useActivity(limit = 10) {
  return useQuery({
    queryKey: ['dashboard', 'activity', limit],
    queryFn: () => api.get<ActivityItem[]>(`/dashboard/activity${toQuery({ limit })}`),
    staleTime: STALE_SHORT,
  });
}

// The dashboard renders its insight deck from useInsights({ status:
// 'active' }); the single-card GET /dashboard/insight endpoint still exists
// for contract stability but the web app no longer consumes it.

// --------------------------------------------------------------- properties

export function useProperties() {
  return useQuery({
    queryKey: ['properties'],
    queryFn: () => api.get<PropertyWithStats[]>('/properties'),
    staleTime: STALE_SHORT,
  });
}

export function usePropertyDetail(id: string | undefined) {
  return useQuery({
    queryKey: ['properties', id],
    queryFn: () => api.get<PropertyDetailResponse>(`/properties/${id}`),
    enabled: Boolean(id),
    staleTime: STALE_SHORT,
  });
}

function invalidateProperty(qc: ReturnType<typeof useQueryClient>, id?: string) {
  void qc.invalidateQueries({ queryKey: ['properties'] });
  if (id) void qc.invalidateQueries({ queryKey: ['properties', id] });
  void qc.invalidateQueries({ queryKey: ['dashboard'] });
  // Onboarding step completion derives from portfolio data, so entity writes
  // (here and in the tenant/lease/ledger helpers) refresh the checklist.
  void qc.invalidateQueries({ queryKey: ['onboarding'] });
}

export function useCreateProperty() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreatePropertyInput) => api.post<Property>('/properties', input),
    onSuccess: () => invalidateProperty(qc),
  });
}

export function useUpdateProperty() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: UpdatePropertyInput & { id: string }) =>
      api.patch<Property>(`/properties/${id}`, input),
    onSuccess: (_data, { id }) => invalidateProperty(qc, id),
  });
}

export function useArchiveProperty() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/properties/${id}`),
    onSuccess: (_data, id) => invalidateProperty(qc, id),
  });
}

export function useRestoreProperty() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<Property>(`/properties/${id}/restore`),
    onSuccess: (_data, id) => invalidateProperty(qc, id),
  });
}

// ------------------------------------------------------------ mortgages/value
// Mortgages and valuations (PLAN-REAL-EQUITY Phase 1) are property-attached
// records read off PropertyDetailResponse (mortgages[]/latestValuation/equity)
// — no separate list query for the hub card. Writes invalidate the property
// detail the same way unit writes do.

export function useCreateMortgage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ propertyId, ...input }: CreateMortgageInput & { propertyId: string }) =>
      api.post<Mortgage>(`/properties/${propertyId}/mortgages`, input),
    onSuccess: (_data, { propertyId }) => invalidateProperty(qc, propertyId),
  });
}

/** PATCH /mortgages/:id — also the re-checkpoint path (balanceCents +
 *  balanceAsOfDate submitted together). */
export function useUpdateMortgage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      propertyId: _propertyId,
      ...input
    }: UpdateMortgageInput & { id: string; propertyId: string }) =>
      api.patch<Mortgage>(`/mortgages/${id}`, input),
    onSuccess: (_data, { propertyId }) => invalidateProperty(qc, propertyId),
  });
}

export function useArchiveMortgage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }: { id: string; propertyId: string }) => api.delete(`/mortgages/${id}`),
    onSuccess: (_data, { propertyId }) => invalidateProperty(qc, propertyId),
  });
}

export function useRestoreMortgage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }: { id: string; propertyId: string }) =>
      api.post<Mortgage>(`/mortgages/${id}/restore`),
    onSuccess: (_data, { propertyId }) => invalidateProperty(qc, propertyId),
  });
}

/** Full valuation history for the "Valuation history" modal — fetched lazily
 *  (enabled only while the modal is open, mirroring useOpenRentCharges). */
export function usePropertyValuations(propertyId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ['properties', propertyId, 'valuations'],
    queryFn: () => api.get<PropertyValuation[]>(`/properties/${propertyId}/valuations`),
    enabled: Boolean(propertyId) && enabled,
    staleTime: STALE_SHORT,
  });
}

function invalidateValuations(qc: ReturnType<typeof useQueryClient>, propertyId: string) {
  invalidateProperty(qc, propertyId);
  void qc.invalidateQueries({ queryKey: ['properties', propertyId, 'valuations'] });
}

export function useCreateValuation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ propertyId, ...input }: CreatePropertyValuationInput & { propertyId: string }) =>
      api.post<PropertyValuation>(`/properties/${propertyId}/valuations`, input),
    onSuccess: (_data, { propertyId }) => invalidateValuations(qc, propertyId),
  });
}

export function useDeleteValuation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }: { id: string; propertyId: string }) => api.delete(`/valuations/${id}`),
    onSuccess: (_data, { propertyId }) => invalidateValuations(qc, propertyId),
  });
}

// -------------------------------------------------------------------- units

export function useUnitDetail(id: string | undefined) {
  return useQuery({
    queryKey: ['units', id],
    queryFn: () => api.get<UnitDetailResponse>(`/units/${id}`),
    enabled: Boolean(id),
    staleTime: STALE_SHORT,
  });
}

// A unit write ripples through its property (occupancy) and the unit's own
// detail page.
function invalidateUnit(qc: ReturnType<typeof useQueryClient>, id: string, propertyId: string) {
  invalidateProperty(qc, propertyId);
  void qc.invalidateQueries({ queryKey: ['units', id] });
}

export function useCreateUnit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ propertyId, ...input }: CreateUnitInput & { propertyId: string }) =>
      api.post<Unit>(`/properties/${propertyId}/units`, input),
    onSuccess: (_data, { propertyId }) => invalidateProperty(qc, propertyId),
  });
}

export function useUpdateUnit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, propertyId: _propertyId, ...input }: UpdateUnitInput & { id: string; propertyId: string }) =>
      api.patch<Unit>(`/units/${id}`, input),
    onSuccess: (_data, { id, propertyId }) => invalidateUnit(qc, id, propertyId),
  });
}

export function useArchiveUnit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }: { id: string; propertyId: string }) => api.delete(`/units/${id}`),
    onSuccess: (_data, { id, propertyId }) => invalidateUnit(qc, id, propertyId),
  });
}

export function useRestoreUnit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }: { id: string; propertyId: string }) =>
      api.post<Unit>(`/units/${id}/restore`),
    onSuccess: (_data, { id, propertyId }) => invalidateUnit(qc, id, propertyId),
  });
}

// ------------------------------------------------------------------ tenants

export function useTenants() {
  return useQuery({
    queryKey: ['tenants'],
    queryFn: () => api.get<TenantListRow[]>('/tenants'),
    staleTime: STALE_SHORT,
  });
}

export function useTenantDetail(id: string | undefined) {
  return useQuery({
    queryKey: ['tenants', id],
    queryFn: () => api.get<TenantDetailResponse>(`/tenants/${id}`),
    enabled: Boolean(id),
    staleTime: STALE_SHORT,
  });
}

function invalidateTenant(qc: ReturnType<typeof useQueryClient>, id?: string) {
  void qc.invalidateQueries({ queryKey: ['tenants'] });
  if (id) void qc.invalidateQueries({ queryKey: ['tenants', id] });
  void qc.invalidateQueries({ queryKey: ['onboarding'] });
}

export function useCreateTenant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateTenantInput) => api.post<Tenant>('/tenants', input),
    onSuccess: () => invalidateTenant(qc),
  });
}

export function useUpdateTenant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: UpdateTenantInput & { id: string }) =>
      api.patch<Tenant>(`/tenants/${id}`, input),
    onSuccess: (_data, { id }) => invalidateTenant(qc, id),
  });
}

export function useArchiveTenant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/tenants/${id}`),
    onSuccess: (_data, id) => invalidateTenant(qc, id),
  });
}

export function useRestoreTenant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<Tenant>(`/tenants/${id}/restore`),
    onSuccess: (_data, id) => invalidateTenant(qc, id),
  });
}

// -------------------------------------------------------------- contractors

export function useContractors() {
  return useQuery({
    queryKey: ['contractors'],
    queryFn: () => api.get<ContractorListRow[]>('/contractors'),
    staleTime: STALE_SHORT,
  });
}

export function useContractor(id: string | undefined) {
  return useQuery({
    queryKey: ['contractors', id],
    queryFn: () => api.get<ContractorDetailResponse>(`/contractors/${id}`),
    enabled: Boolean(id),
    staleTime: STALE_SHORT,
  });
}

function invalidateContractors(qc: ReturnType<typeof useQueryClient>) {
  void qc.invalidateQueries({ queryKey: ['contractors'] });
}

export function useCreateContractor() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateContractorInput) => api.post<Contractor>('/contractors', input),
    onSuccess: () => invalidateContractors(qc),
  });
}

export function useUpdateContractor() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: UpdateContractorInput & { id: string }) =>
      api.patch<Contractor>(`/contractors/${id}`, input),
    onSuccess: () => invalidateContractors(qc),
  });
}

export function useArchiveContractor() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/contractors/${id}`),
    onSuccess: () => invalidateContractors(qc),
  });
}

// POST /contractors/:id/restore exists on the API for parity with tenants,
// but no UI surface exposes archived contractors yet — add a restore hook
// alongside that surface when it lands.

// ----------------------------------------------------------------- work orders
// Maintenance work orders (PRD §5.10) — a work order is to an expense what a
// rent charge is to a deposit. `costCents`/`quoteVarianceCents`/`daysOpen`/
// `overdue` are server-derived on every read, never cached separately.

/** `enabled` defaults true (the /maintenance index's unfiltered call); the
 *  ambient surfaces (property/unit/contractor pages) pass `Boolean(id)` so a
 *  transiently-undefined route param never fires an unscoped fetch. */
export function useWorkOrders(filter: WorkOrderFilter = {}, enabled = true) {
  return useQuery({
    queryKey: ['work-orders', 'list', filter],
    queryFn: () =>
      api.get<WorkOrderListRow[]>(
        `/work-orders${toQuery(filter as Record<string, string | number | undefined>)}`,
      ),
    enabled,
    staleTime: STALE_SHORT,
  });
}

/** Every open (non-terminal) work order, newest first — the "Link to work
 *  order…" picker's option list. `enabled` only while the picker is open, the
 *  same lazy-fetch convention as useOpenRentCharges. */
export function useOpenWorkOrders(enabled: boolean) {
  return useQuery({
    queryKey: ['work-orders', 'list', { openOnly: true }],
    queryFn: () => api.get<WorkOrderListRow[]>('/work-orders?openOnly=true'),
    enabled,
    staleTime: STALE_SHORT,
  });
}

export function useWorkOrderDetail(id: string | undefined) {
  return useQuery({
    queryKey: ['work-orders', id],
    queryFn: () => api.get<WorkOrderDetailResponse>(`/work-orders/${id}`),
    enabled: Boolean(id),
    staleTime: STALE_SHORT,
  });
}

function invalidateWorkOrders(qc: ReturnType<typeof useQueryClient>, id?: string) {
  void qc.invalidateQueries({ queryKey: ['work-orders'] });
  if (id) void qc.invalidateQueries({ queryKey: ['work-orders', id] });
}

export function useCreateWorkOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateWorkOrderInput) => api.post<WorkOrderListRow>('/work-orders', input),
    onSuccess: () => invalidateWorkOrders(qc),
  });
}

export function useUpdateWorkOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: UpdateWorkOrderInput & { id: string }) =>
      api.patch<WorkOrderListRow>(`/work-orders/${id}`, input),
    onSuccess: (_data, { id }) => invalidateWorkOrders(qc, id),
  });
}

/** DELETE /work-orders/:id — soft-archive. */
export function useArchiveWorkOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/work-orders/${id}`),
    onSuccess: (_data, id) => invalidateWorkOrders(qc, id),
  });
}

export function useRestoreWorkOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<WorkOrderListRow>(`/work-orders/${id}/restore`),
    onSuccess: (_data, id) => invalidateWorkOrders(qc, id),
  });
}

// POST /contractors/:id/jobs — logs a manual job as a real confirmed expense
// transaction. A `possible_duplicate` response created nothing server-side
// (it's an advisory candidate list, mirroring the review queue's rent-match
// suggestion), so only invalidate contractor data when the job was actually
// `created`.
export function useLogContractorJob() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ contractorId, ...input }: LogContractorJobInput & { contractorId: string }) =>
      api.post<LogContractorJobResponse>(`/contractors/${contractorId}/jobs`, input),
    onSuccess: (response) => {
      // A created job is a real expense transaction, not just a contractor
      // stat — refresh the surfaces that show it too.
      if (response.status === 'created') {
        invalidateContractors(qc);
        void qc.invalidateQueries({ queryKey: ['transactions'] });
        void qc.invalidateQueries({ queryKey: ['dashboard'] });
      }
    },
  });
}

// ------------------------------------------------------------------- leases

export function useLeaseDetail(id: string | undefined) {
  return useQuery({
    queryKey: ['leases', id],
    queryFn: () => api.get<LeaseDetailResponse>(`/leases/${id}`),
    enabled: Boolean(id),
    staleTime: STALE_SHORT,
  });
}

// Lease writes ripple through occupancy (properties), tenant status (tenants),
// the rent schedule (rent), and the dashboard KPIs.
function invalidateLease(qc: ReturnType<typeof useQueryClient>, leaseId?: string) {
  void qc.invalidateQueries({ queryKey: ['properties'] });
  void qc.invalidateQueries({ queryKey: ['tenants'] });
  void qc.invalidateQueries({ queryKey: ['units'] });
  void qc.invalidateQueries({ queryKey: ['rent'] });
  void qc.invalidateQueries({ queryKey: ['dashboard'] });
  void qc.invalidateQueries({ queryKey: ['onboarding'] });
  if (leaseId) void qc.invalidateQueries({ queryKey: ['leases', leaseId] });
}

export function useCreateLease() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateLeaseInput) => api.post<Lease>('/leases', input),
    onSuccess: () => invalidateLease(qc),
  });
}

export function useUpdateLease() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: UpdateLeaseInput & { id: string }) =>
      api.patch<Lease>(`/leases/${id}`, input),
    onSuccess: (_data, { id }) => invalidateLease(qc, id),
  });
}

export function useTerminateLease() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<Lease>(`/leases/${id}/terminate`),
    onSuccess: (_data, id) => invalidateLease(qc, id),
  });
}

export function useAddLeaseTenant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ leaseId, ...input }: AddLeaseTenantInput & { leaseId: string }) =>
      api.post<LeaseWithContext>(`/leases/${leaseId}/tenants`, input),
    onSuccess: (_data, { leaseId }) => invalidateLease(qc, leaseId),
  });
}

export function useRemoveLeaseTenant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ leaseId, tenantId }: { leaseId: string; tenantId: string }) =>
      api.delete(`/leases/${leaseId}/tenants/${tenantId}`),
    onSuccess: (_data, { leaseId }) => invalidateLease(qc, leaseId),
  });
}

export function useCreateRenewal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ leaseId, ...input }: AcceptRenewalInput & { leaseId: string }) =>
      api.post<Lease>(`/leases/${leaseId}/renewal`, input),
    onSuccess: (_data, { leaseId }) => invalidateLease(qc, leaseId),
  });
}

export function useDraftRenewal() {
  return useMutation({
    mutationFn: (leaseId: string) =>
      api.post<RenewalDraftResponse>(`/leases/${leaseId}/renewal-draft`),
  });
}

export function useSendEsign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (leaseId: string) => api.post<EsignEnvelopeResponse>(`/leases/${leaseId}/esign`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['tenants'] });
      void qc.invalidateQueries({ queryKey: ['properties'] });
      void qc.invalidateQueries({ queryKey: ['units'] });
    },
  });
}

// ------------------------------------------------------------- transactions

// `unassigned` filters to property-less rows (`TransactionListQuery.unassigned`,
// a z.boolean() the API's route coerces from the querystring's literal "true").
// `enabled` follows the usePropertyDetail/useOpenRentCharges convention —
// callers that only need this conditionally (e.g. the mortgage-breakdown
// last-month prefill) pass `false` to skip the fetch entirely.
export function useTransactions(
  query: TransactionListQuery & { unassigned?: boolean } = {},
  enabled = true,
) {
  return useQuery({
    queryKey: ['transactions', 'list', query],
    queryFn: () =>
      api.get<TransactionListResponse>(
        `/transactions${toQuery(query as Record<string, string | number | undefined>)}`,
      ),
    enabled,
    staleTime: STALE_SHORT,
    // Keep the current page visible while the next server page loads so paging
    // and filtering don't flash an empty table.
    placeholderData: keepPreviousData,
  });
}

/**
 * Cursor-paged review queue. `data.pages[0].total` is the full filtered count
 * (all pages); fetchNextPage loads the next cursor page.
 */
export function useReviewQueue(filters: ReviewQueueFilter = {}) {
  return useInfiniteQuery({
    queryKey: ['transactions', 'review', filters],
    queryFn: ({ pageParam }) =>
      api.get<ReviewQueueResponse>(`/transactions/review${toQuery({ ...filters, cursor: pageParam })}`),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: STALE_SHORT,
  });
}

// Every money mutation must invalidate through this single helper — hand-
// picked key sets are how insights/rent/tenant caches went stale while the
// ledger/dashboard refreshed (see docs/WHATS_NEXT.md "Money surfaces go
// stale after writes"). `['reports']` stays excluded: reports are immutable
// snapshots (see useReportDetail below), not live derivations.
function invalidateFinancials(qc: ReturnType<typeof useQueryClient>) {
  void qc.invalidateQueries({ queryKey: ['transactions'] });
  void qc.invalidateQueries({ queryKey: ['dashboard'] });
  void qc.invalidateQueries({ queryKey: ['properties'] });
  void qc.invalidateQueries({ queryKey: ['onboarding'] });
  void qc.invalidateQueries({ queryKey: ['rent'] });
  void qc.invalidateQueries({ queryKey: ['tenants'] });
  void qc.invalidateQueries({ queryKey: ['insights'] });
  void qc.invalidateQueries({ queryKey: ['units'] }); // unit detail carries its own P&L
  // Confirming/editing/unlinking an expense's workOrderId moves derived cost.
  void qc.invalidateQueries({ queryKey: ['work-orders'] });
}

export function useCreateTransaction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateTransactionInput) =>
      api.post<CreateTransactionResponse>('/transactions', input),
    onSuccess: () => invalidateFinancials(qc),
  });
}

export function useConfirmTransaction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: ConfirmTransactionInput & { id: string }) =>
      api.post<Transaction>(`/transactions/${id}/confirm`, input),
    // Confirming with a rentPaymentId flips a RentPayment to paid, so the
    // tracker and tenant payment history change alongside the ledger —
    // invalidateFinancials already covers rent/tenants.
    onSuccess: () => invalidateFinancials(qc),
  });
}

/** POST /transactions/:id/dismiss — deny a pending item; it never hits reports. */
export function useDismissTransaction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<Transaction>(`/transactions/${id}/dismiss`, {}),
    onSuccess: () => invalidateFinancials(qc),
  });
}

/** Move a row to the other side — Rental ↔ Home (PLAN-MYHOME §5). Owner only. */
export function useMoveTransaction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<MoveTransactionResponse>(`/transactions/${id}/move`, {}),
    onSuccess: () => {
      invalidateFinancials(qc);
      // A move takes a row off one side's shared inbox and onto the other
      // side's review queue, so the inbox count changes with it.
      void qc.invalidateQueries({ queryKey: ['bank-inbox'] });
    },
  });
}

/** Bulk-confirm the filtered queue (AI suggestions only; rent matches skipped). */
export function useConfirmAllReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (filters: ReviewQueueFilter) =>
      api.post<ConfirmAllReviewResponse>('/transactions/review/confirm-all', filters),
    onSuccess: () => invalidateFinancials(qc),
  });
}

/** Bulk-dismiss the filtered queue. */
export function useDismissAllReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (filters: ReviewQueueFilter) =>
      api.post<DismissAllReviewResponse>('/transactions/review/dismiss-all', filters),
    onSuccess: () => invalidateFinancials(qc),
  });
}

export function useUpdateTransaction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: UpdateTransactionInput & { id: string }) =>
      api.patch<Transaction>(`/transactions/${id}`, input),
    onSuccess: () => invalidateFinancials(qc),
  });
}

/** DELETE /transactions/:id — permanent; removes the row from every report. */
export function useDeleteTransaction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/transactions/${id}`),
    onSuccess: () => invalidateFinancials(qc),
  });
}

/** POST /transactions/:id/restore — dismissed → pending_review; 400 otherwise. */
export function useRestoreTransaction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<Transaction>(`/transactions/${id}/restore`),
    onSuccess: () => invalidateFinancials(qc),
  });
}

/** POST /transactions/receipt — pre-fills the form; never saves. */
export function useScanReceipt() {
  return useMutation({
    mutationFn: (form: FormData) => api.postForm<ReceiptScanResponse>('/transactions/receipt', form),
  });
}

export function useImportTransactions() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<ImportTransactionsResponse>('/transactions/import'),
    onSuccess: () => {
      // Imports create/update/delete ledger rows and stamp the plaid
      // integration's lastSyncedAt.
      invalidateFinancials(qc);
      void qc.invalidateQueries({ queryKey: ['integrations'] });
      // A sync records the bank accounts it saw (Settings → Bank, PLAN-MYHOME §5a).
      void qc.invalidateQueries({ queryKey: ['bank-accounts'] });
      // Imported rows from a shared account can land in the inbox awaiting a
      // side, so the "Which side?" count is derived from this same sync.
      void qc.invalidateQueries({ queryKey: ['bank-inbox'] });
    },
  });
}

// Post-confirm bank corrections (WS5) — the sync pipeline restated or voided a
// row the landlord already reviewed. Keyed under the ['transactions'] prefix
// (not a sibling top-level key) so invalidateFinancials' `['transactions']`
// sweep refetches it alongside the ledger/review queue.
export function useBankDiscrepancies() {
  return useQuery({
    queryKey: ['transactions', 'bank-discrepancies'],
    queryFn: () => api.get<BankDiscrepancyListResponse>('/transactions/bank-discrepancies'),
    staleTime: STALE_SHORT,
  });
}

/** Applies the bank's restated/removed version via the guarded update/remove
 *  path — 400s (e.g. still rent-linked) leave the discrepancy pending. */
export function useAcceptBankDiscrepancy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api.post<BankDiscrepancyResolution>(`/transactions/bank-discrepancies/${id}/accept`),
    onSuccess: () => invalidateFinancials(qc),
  });
}

/** Terminal keep-my-version resolution. */
export function useDismissBankDiscrepancy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api.post<BankDiscrepancyResolution>(`/transactions/bank-discrepancies/${id}/dismiss`),
    onSuccess: () => invalidateFinancials(qc),
  });
}

// ------------------------------------------------------- recurring templates
// A template is a standing instruction, never a ledger row (PLAN-REAL-EQUITY
// §2/Phase 2b) — it gets its own list query rather than riding a parent
// entity the way mortgages/valuations ride property detail. `nextOccurrence`
// is always server-derived; nothing here recomputes it.

export function useRecurringTemplates(includeArchived = false) {
  return useQuery({
    queryKey: ['recurring-templates', { includeArchived }],
    queryFn: () =>
      api.get<RecurringTemplateListResponse>(
        `/recurring-templates${toQuery({ includeArchived: includeArchived ? 'true' : undefined })}`,
      ),
    staleTime: STALE_SHORT,
  });
}

function invalidateRecurringTemplates(qc: ReturnType<typeof useQueryClient>) {
  void qc.invalidateQueries({ queryKey: ['recurring-templates'] });
}

export function useCreateRecurringTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateRecurringTemplateInput) =>
      api.post<RecurringTemplate>('/recurring-templates', input),
    // Draft-on-create (decision D2) can land a row in the review queue
    // immediately when the current occurrence is already due, so this
    // invalidates financials too, not just the template list.
    onSuccess: () => {
      invalidateRecurringTemplates(qc);
      invalidateFinancials(qc);
    },
  });
}

export function useUpdateRecurringTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: UpdateRecurringTemplateInput & { id: string }) =>
      api.patch<RecurringTemplate>(`/recurring-templates/${id}`, input),
    onSuccess: () => invalidateRecurringTemplates(qc),
  });
}

/** DELETE /recurring-templates/:id — archive = pause. Stops future drafts;
 *  never touches a row already drafted. */
export function useArchiveRecurringTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/recurring-templates/${id}`),
    onSuccess: () => invalidateRecurringTemplates(qc),
  });
}

/** POST /recurring-templates/:id/restore — resume. Never backfills what was
 *  missed while paused; only the next due occurrence drafts. */
export function useRestoreRecurringTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api.post<RecurringTemplate>(`/recurring-templates/${id}/restore`),
    onSuccess: () => invalidateRecurringTemplates(qc),
  });
}

// ---------------------------------------------------------------- documents

export function useDocuments(query: DocumentListQuery = {}) {
  return useQuery({
    queryKey: ['documents', query],
    queryFn: () =>
      api.get<DocumentListResponse>(
        `/documents${toQuery(query as Record<string, string | number | undefined>)}`,
      ),
    staleTime: STALE_SHORT,
  });
}

function invalidateDocuments(qc: ReturnType<typeof useQueryClient>) {
  void qc.invalidateQueries({ queryKey: ['documents'] });
}

/** POST /documents — multipart FormData: file + entityType/entityId/type/name?. */
export function useUploadDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (form: FormData) => api.postForm<Document>('/documents', form),
    onSuccess: (_doc, form) => {
      invalidateDocuments(qc);
      // A receipt upload sets the transaction's receiptUrl server-side.
      if (form.get('entityType') === 'transaction') {
        void qc.invalidateQueries({ queryKey: ['transactions'] });
      }
    },
  });
}

/**
 * PATCH /documents/:id — also the "move to another entity" relink: passing
 * entityType+entityId together moves the document. `currentEntityType` (the
 * document's entityType *before* the move, mirroring useDeleteDocument) is
 * client-only — stripped from the PATCH body — so a move into or out of a
 * transaction invalidates the ledger's paperclip counts either way.
 */
export function useUpdateDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      currentEntityType: _currentEntityType,
      ...input
    }: UpdateDocumentInput & { id: string; currentEntityType?: DocumentEntityType }) =>
      api.patch<Document>(`/documents/${id}`, input),
    onSuccess: (_doc, { entityType, currentEntityType }) => {
      invalidateDocuments(qc);
      if (entityType === 'transaction' || currentEntityType === 'transaction') {
        void qc.invalidateQueries({ queryKey: ['transactions'] });
      }
    },
  });
}

export function useDeleteDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }: { id: string; entityType?: DocumentEntityType }) =>
      api.delete(`/documents/${id}`),
    onSuccess: (_res, { entityType }) => {
      invalidateDocuments(qc);
      // Deleting a transaction doc clears the row's receiptUrl/documentCount.
      if (entityType === 'transaction') {
        void qc.invalidateQueries({ queryKey: ['transactions'] });
      }
    },
  });
}

// --------------------------------------------------------------- categories

export function useCategories() {
  return useQuery({
    queryKey: ['categories'],
    queryFn: () => api.get<Category[]>('/categories'),
    staleTime: STALE_LONG,
  });
}

export function useCreateCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateCategoryInput) => api.post<Category>('/categories', input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['categories'] });
    },
  });
}

// --------------------------------------------------------------------- rent

export function useRentTracker(period: string) {
  return useQuery({
    queryKey: ['rent', 'tracker', period],
    queryFn: () => api.get<RentTrackerResponse>(`/rent/tracker${toQuery({ period })}`),
    staleTime: STALE_SHORT,
  });
}

// Rent-categorized income that could apply to a still-open charge but isn't
// linked — the Rent page's "Link deposit to rent?" nudges.
export function useUnlinkedRentDeposits(period: string) {
  return useQuery({
    queryKey: ['rent', 'unlinked-deposits', period],
    queryFn: () =>
      api.get<UnlinkedRentDepositsResponse>(`/rent/unlinked-deposits${toQuery({ period })}`),
    staleTime: STALE_SHORT,
  });
}

// Every open (due/processing) rent charge with a positive remaining balance —
// the manual charge picker's option list (rent-match v2: the review queue's
// "Link to rent…" button, for deposits the heuristic missed). `enabled` only
// while the picker modal is open — no point fetching until asked.
export function useOpenRentCharges(enabled: boolean) {
  return useQuery({
    queryKey: ['rent', 'open-charges'],
    queryFn: () => api.get<OpenRentChargesResponse>('/rent/open-charges'),
    enabled,
    staleTime: STALE_SHORT,
  });
}

// Set/clear a co-tenant's expected share of the rent (null = even split).
export function useSetLeaseTenantShare() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { leaseId: string; tenantId: string; shareCents: number | null }) =>
      api.patch(`/leases/${input.leaseId}/tenants/${input.tenantId}`, {
        shareCents: input.shareCents,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['leases'] });
      void qc.invalidateQueries({ queryKey: ['rent'] });
      // Shares surface on the property hub too (TenantQuickSheet).
      void qc.invalidateQueries({ queryKey: ['properties'] });
    },
  });
}

export function useRecordPayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: RecordRentPaymentInput) => api.post<RentPayment>('/rent/payments', input),
    onSuccess: () => invalidateFinancials(qc),
  });
}

// Undo one deposit link — recomputes the charge's paidCents/status; the
// ledger transaction survives as an ordinary confirmed row.
export function useUnlinkDeposit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { rentPaymentId: string; depositId: string }) =>
      api.delete(`/rent/payments/${input.rentPaymentId}/deposits/${input.depositId}`),
    onSuccess: () => invalidateFinancials(qc),
  });
}

// Repair which co-tenant an already-linked deposit credits — attribution
// only, no money moves. `tenantId: null` clears it back to "we don't know
// who paid".
export function useAttributeDeposit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      rentPaymentId,
      depositId,
      ...input
    }: AttributeRentDepositInput & { rentPaymentId: string; depositId: string }) =>
      api.patch<RentPayment>(`/rent/payments/${rentPaymentId}/deposits/${depositId}`, input),
    onSuccess: () => invalidateFinancials(qc),
  });
}

export function useSendReminders() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SendRemindersInput) =>
      api.post<SendRemindersResponse>('/rent/reminders', input),
    onSuccess: () => invalidateFinancials(qc),
  });
}

// Apply a late fee to a charge that's past its grace period (WS7). `feeCents`
// omitted (the common case — the tracker button doesn't know the lease's
// effective policy up front) resolves server-side to the lease override or
// the account default; always an explicit human click, never automatic.
export function useApplyLateFee() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: ApplyLateFeeInput & { id: string }) =>
      api.post<RentPayment>(`/rent/payments/${id}/late-fee`, input),
    onSuccess: () => invalidateFinancials(qc),
  });
}

// Waive (remove) an applied late fee — resets it to 0. The server rejects
// this once the charge is fully collected against its total (would strand an
// overpayment).
export function useWaiveLateFee() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/rent/payments/${id}/late-fee`),
    onSuccess: () => invalidateFinancials(qc),
  });
}

// ------------------------------------------------------------------ reports

export function useReportsLibrary() {
  return useQuery({
    queryKey: ['reports', 'library'],
    queryFn: () => api.get<ReportTypeInfo[]>('/reports/library'),
    staleTime: STALE_LONG,
  });
}

export function useReports(filters: { type?: ReportType; taxYear?: number } = {}) {
  return useQuery({
    queryKey: ['reports', 'list', filters],
    queryFn: () => api.get<Report[]>(`/reports${toQuery(filters)}`),
    staleTime: STALE_SHORT,
  });
}

export function useReportDetail(id: string | undefined) {
  return useQuery({
    queryKey: ['reports', 'detail', id],
    queryFn: () => api.get<ReportDetailResponse>(`/reports/${id}`),
    enabled: Boolean(id),
    staleTime: STALE_LONG, // reports are snapshots — they never change
  });
}

export function useGenerateReport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: GenerateReportInput) => api.post<Report>('/reports/generate', input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['reports'] });
    },
  });
}

export function useEmailReport() {
  return useMutation({
    mutationFn: ({ id, to }: { id: string; to: string }) =>
      api.post<void>(`/reports/${id}/email`, { to }),
  });
}

// No hook for GET /reports/weekly-brief/latest: the brief is delivered as the
// weekly notification email, not rendered in the web app. The endpoint stays —
// it backs the assistant's get_latest_weekly_brief tool — and the brief itself
// is readable as a normal report under /reports/:id.

// ----------------------------------------------------------------- insights

export function useInsights(filters: { status?: InsightStatus; scope?: InsightScope } = {}) {
  return useQuery({
    queryKey: ['insights', filters],
    queryFn: () => api.get<Insight[]>(`/insights${toQuery(filters)}`),
    staleTime: STALE_SHORT,
  });
}

export function useDismissInsight() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<Insight>(`/insights/${id}/dismiss`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['insights'] });
      void qc.invalidateQueries({ queryKey: ['properties'] });
      void qc.invalidateQueries({ queryKey: ['tenants'] });
    },
  });
}

/** Records that the user executed the insight's suggested action (the server
 *  audits it as ai_suggested_user_confirmed). Same invalidations as dismiss —
 *  the card leaves every active list. */
export function useMarkInsightActioned() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<Insight>(`/insights/${id}/actioned`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['insights'] });
      void qc.invalidateQueries({ queryKey: ['properties'] });
      void qc.invalidateQueries({ queryKey: ['tenants'] });
    },
  });
}

// Monthly reviews are plain Report rows — they list, view, and generate
// through the /reports hooks above (the dedicated /insights/monthly-reviews
// API routes still exist for contract stability, but the web app no longer
// needs them since the standalone AI Insights page was retired).

// ------------------------------------------------------ settings/integrations

export function useSettings() {
  return useQuery({
    queryKey: ['settings'],
    queryFn: () => api.get<AccountSettings>('/settings/account'),
    staleTime: STALE_LONG,
  });
}

export function useUpdateSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateAccountSettingsInput) =>
      api.patch<AccountSettings>('/settings/account', input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['settings'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] }); // tax rate affects set-aside
    },
  });
}

// Per-user notification prefs (F2): self-service — every member reads and
// writes only their own row (the server scopes by the authenticated user;
// demo mode uses the account-level row), so there is no permission gating.
export function useNotificationPrefs() {
  return useQuery({
    queryKey: ['settings', 'notifications'],
    queryFn: () => api.get<NotificationPrefs>('/settings/notifications'),
    staleTime: STALE_LONG,
  });
}

export function useUpdateNotificationPrefs() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: NotificationPrefs) =>
      api.put<NotificationPrefs>('/settings/notifications', input),
    onSuccess: (data) => {
      // Seed the cache from the PUT response (the authoritative full prefs
      // object) so the checkboxes reflect the save immediately and a rapid
      // follow-up toggle builds its full-replace payload from fresh data —
      // and return the invalidate promise so isPending covers the refetch.
      qc.setQueryData(['settings', 'notifications'], data);
      return qc.invalidateQueries({ queryKey: ['settings', 'notifications'] });
    },
  });
}

// --------------------------------------------------------------- team

/** The signed-in user's own role + granted permissions (drives write-UI gating). */
export function useCurrentUser() {
  return useQuery({
    queryKey: ['current-user'],
    queryFn: () => api.get<CurrentUser>('/settings/me'),
    staleTime: STALE_LONG,
  });
}

export function useTeam() {
  return useQuery({
    queryKey: ['team'],
    queryFn: () => api.get<TeamResponse>('/team'),
    staleTime: STALE_SHORT,
  });
}

export function useInviteMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: InviteMemberInput) => api.post<PendingInvite>('/team/invites', input),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['team'] }),
  });
}

export function useRevokeInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/team/invites/${id}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['team'] }),
  });
}

export function useUpdateMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, input }: { userId: string; input: UpdateMemberInput }) =>
      api.patch(`/team/members/${userId}`, input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['team'] });
      void qc.invalidateQueries({ queryKey: ['current-user'] });
    },
  });
}

export function useRemoveMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => api.delete(`/team/members/${userId}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['team'] }),
  });
}

// ----------------------------------------------------------------- feedback

/** POST /feedback — beta feedback from the shell's "Send feedback" modal.
 *  No cache invalidation: there is no in-app read surface for feedback. */
export function useSubmitFeedback() {
  return useMutation({
    mutationFn: (input: CreateFeedbackInput) => api.post<Feedback>('/feedback', input),
  });
}

// --------------------------------------------------------------- onboarding

const KNOWN_ONBOARDING_STEPS = new Set<string>(OnboardingStepIdSchema.options);

/**
 * Deploy-skew guard: the web bundle and the API container never update
 * atomically (Worker assets flip instantly, the container rolls; browsers
 * also cache old bundles), so around a deploy the server can send onboarding
 * step ids this bundle doesn't know. Drop them — rendering an unknown id has
 * no STEP_META entry and would crash the whole dashboard.
 */
function sanitizeOnboarding(state: OnboardingState): OnboardingState {
  return { ...state, steps: state.steps.filter((s) => KNOWN_ONBOARDING_STEPS.has(s.id)) };
}

export function useOnboarding() {
  return useQuery({
    queryKey: ['onboarding'],
    queryFn: async () => sanitizeOnboarding(await api.get<OnboardingState>('/onboarding')),
    staleTime: STALE_SHORT,
  });
}

export function useUpdateOnboarding() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateOnboardingInput) =>
      api.patch<OnboardingState>('/onboarding', input),
    onSuccess: (state) => {
      qc.setQueryData(['onboarding'], sanitizeOnboarding(state));
    },
  });
}

export function useIntegrations() {
  // Bank connections live on the Rental side (PLAN-MYHOME §5a routes their
  // imports later), so the Home side doesn't ask for them.
  const mode = useAccountMode();
  return useQuery({
    queryKey: ['integrations'],
    queryFn: () => api.get<Integration[]>('/integrations'),
    staleTime: STALE_SHORT,
    enabled: mode === 'rental',
  });
}

/** Registered push devices — fetched only in the iOS shell (Settings card). */
export function usePushDevices(enabled = true) {
  return useQuery({
    queryKey: ['devices'],
    queryFn: () => api.get<PushDevice[]>('/devices'),
    staleTime: STALE_SHORT,
    enabled,
  });
}

export function useConnectIntegration() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (type: IntegrationType) => api.post<Integration>(`/integrations/${type}/connect`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['integrations'] });
      // A bank feed completes the onboarding "connect your bank" step.
      void qc.invalidateQueries({ queryKey: ['onboarding'] });
    },
  });
}

export function useDisconnectIntegration() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/integrations/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['integrations'] });
      void qc.invalidateQueries({ queryKey: ['onboarding'] });
    },
  });
}

export function useCreatePlaidLinkToken() {
  return useMutation({
    mutationFn: () => api.post<LinkTokenResponse>('/integrations/plaid/link-token'),
  });
}

export function useExchangePlaidPublicToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (publicToken: string) =>
      api.post<Integration>('/integrations/plaid/exchange', { publicToken }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['integrations'] });
      void qc.invalidateQueries({ queryKey: ['onboarding'] });
    },
  });
}

export function useCreateStripeFcSession() {
  return useMutation({
    mutationFn: () => api.post<StripeFcSessionResponse>('/integrations/stripe_fc/session'),
  });
}

export function useCompleteStripeFcSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (sessionId: string) =>
      api.post<Integration>('/integrations/stripe_fc/complete', { sessionId }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['integrations'] });
      void qc.invalidateQueries({ queryKey: ['onboarding'] });
    },
  });
}

// ── Home mode (docs/PLAN-MYHOME.md) ─────────────────────────────────────────
// The home-space endpoints only exist on the Rental side, so they pin the
// mode; the profile and summary run on the Home side via the stored mode.

export function useHomeSpace(enabled = true) {
  return useQuery({
    queryKey: ['home-space'],
    queryFn: () => api.getRental<HomeSpaceStatus>('/home/space'),
    staleTime: STALE_LONG,
    enabled,
  });
}

export function useCreateHomeSpace() {
  return useMutation({
    mutationFn: () => api.postRental<HomeSpace>('/home/space'),
  });
}

export function useHomeProfile() {
  return useQuery({
    queryKey: ['home-profile'],
    queryFn: () => api.get<HomeProfileStatus>('/home/profile'),
    staleTime: STALE_SHORT,
  });
}

export function useSaveHomeProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: HomeProfileInput) => api.put<HomeProfile>('/home/profile', input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['home-profile'] });
      void qc.invalidateQueries({ queryKey: ['home-summary'] });
    },
  });
}

export function useHomeSummary() {
  return useQuery({
    queryKey: ['home-summary'],
    queryFn: () => api.get<HomeSummary>('/home/summary'),
    staleTime: STALE_SHORT,
  });
}

/** Settings → Bank (PLAN-MYHOME §5a): the owner's bank accounts and their sides. */
export function useBankAccounts(enabled = true) {
  return useQuery({
    queryKey: ['bank-accounts'],
    queryFn: () => api.get<BankAccountList>('/bank-accounts'),
    staleTime: STALE_SHORT,
    enabled,
  });
}

export function useSetBankAccountSide() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, side }: { id: string; side: BankAccountSide }) =>
      api.put<BankAccount>(`/bank-accounts/${id}`, { side }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['bank-accounts'] }),
  });
}

// A shared account's rows arrive on neither side's ledger until the owner says
// where they belong. GET /bank-inbox is owner-only and returns the same list
// from either side, so this is one query rather than one per side.
export function useBankInbox(enabled = true) {
  return useQuery({
    queryKey: ['bank-inbox'],
    queryFn: () => api.get<BankInboxResponse>('/bank-inbox'),
    staleTime: STALE_SHORT,
    enabled,
  });
}

/** POST /bank-inbox/:id/route — creates a pending_review row on the chosen
 *  side. That's a ledger write, so it invalidates through the same helper as
 *  every other money mutation (plus the inbox itself, whose count just dropped). */
export function useRouteBankInboxItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, side }: RouteBankInboxItemInput & { id: string }) =>
      api.post<RouteBankInboxItemResponse>(`/bank-inbox/${id}/route`, { side }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['bank-inbox'] });
      invalidateFinancials(qc);
    },
  });
}
