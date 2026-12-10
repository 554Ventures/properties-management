// HM-29 — bank-account routing surface, three groups:
//   1. Settings → Bank accounts: the per-account side picker (rental/home),
//      the "set up Home first" gating, the member-role hide, and a11y.
//   2. Settings on the Home side: the shared-settings note replaces the
//      Rental-only sections (Integrations / Team) while Bank accounts stays
//      editable.
//   3. Move to Home / Move to Rental from the review-queue row actions.
//
// Both provider SDKs are mocked so tests never load a real hosted iframe, and
// the account-mode switch is driven through ../state/accountMode so the Home
// side can be exercised without a second signed-in session.
import type { AccountSettings, ReviewQueueItem, ReviewQueueResponse } from '@hearth/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider, ToastViewport } from '../components/ui/Toast';
import { MoneyReview } from '../pages/MoneyReview';
import { Settings } from '../pages/Settings';
import { resetAccountModeForTests, setAccountMode } from '../state/accountMode';

const openMock = vi.fn();
let capturedOnSuccess: ((publicToken: string) => void) | undefined;

vi.mock('react-plaid-link', () => ({
  usePlaidLink: ({ onSuccess }: { onSuccess: (token: string) => void }) => {
    capturedOnSuccess = onSuccess;
    return { open: openMock, ready: true, error: null, exit: vi.fn(), submit: vi.fn() };
  },
}));

const collectAccountsMock = vi.fn();
const loadStripeMock = vi.fn(async () => ({
  collectFinancialConnectionsAccounts: collectAccountsMock,
}));

vi.mock('@stripe/stripe-js', () => ({
  loadStripe: (...args: unknown[]) => loadStripeMock(...(args as [])),
}));

// Auth defaults to demo mode (enabled: false) for every test below, matching
// the real useAuth() context value when no <AuthProvider> wraps the tree.
// Individual tests override via useAuthMock.mockReturnValue(...) to exercise
// the member-role gating (GET /settings/me returns role 'member').
const { useAuthMock } = vi.hoisted(() => ({ useAuthMock: vi.fn() }));
vi.mock('../state/auth', () => ({ useAuth: useAuthMock }));

const demoAuth = {
  enabled: false,
  session: null,
  loading: false,
  recovering: false,
  endRecovery: vi.fn(),
  signOut: vi.fn(),
};

// This jsdom build has no localStorage, and the side picker / account-mode
// switch read through it, so back it with a Map for the duration of the run.
const memory = new Map<string, string>();
Object.defineProperty(window, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => void memory.set(k, v),
    removeItem: (k: string) => void memory.delete(k),
    clear: () => memory.clear(),
  },
});

const account: AccountSettings = {
  id: 'acc1',
  name: 'Test User',
  email: 'test@example.com',
  timezone: 'America/New_York',
  taxRatePct: 20,
  taxYearStartMonth: 1,
  graceDays: 0,
  graceDaysBasis: 'calendar',
  defaultLateFeeCents: 0,
  createdAt: '2025-01-01T00:00:00.000Z',
  deletionRequestedAt: null,
  homeEnabled: true,
};

const bankItem: ReviewQueueItem = {
  id: 'tx-bank',
  accountId: 'acc1',
  propertyId: null,
  unitId: null,
  categoryId: null,
  date: '2026-07-04T00:00:00.000Z',
  amountCents: 115000,
  type: 'income',
  description: 'CON EDISON',
  vendor: null,
  source: 'bank',
  status: 'pending_review',
  classification: null,
  aiSuggestedCategoryId: null,
  aiConfidence: null,
  receiptUrl: null,
  createdAt: '2026-07-04T00:00:00.000Z',
  updatedAt: '2026-07-04T00:00:00.000Z',
  aiSuggestedCategoryName: null,
  rentMatch: null,
};

const reviewQueue: ReviewQueueResponse = {
  items: [bankItem],
  nextCursor: null,
  total: 1,
};

const bankAccounts = {
  homeSpaceExists: true,
  bankAccounts: [
    {
      id: 'ba1',
      integrationId: 'i1',
      bankAccountId: 'acct_chk',
      name: 'Everyday Checking',
      mask: '1234',
      side: 'rental',
    },
    {
      id: 'ba2',
      integrationId: 'i1',
      bankAccountId: 'acct_visa',
      name: 'Visa',
      mask: '9876',
      side: 'home',
    },
  ],
};

const homeSpace = {
  homeSpace: {
    id: 'h1',
    parentAccountId: 'acc1',
    name: 'My Home',
    createdAt: '2026-12-09T00:00:00.000Z',
  },
};

const ownerMe = { userId: null, role: 'owner', permissions: [] };
const memberMe = { userId: null, role: 'member', permissions: [] };

interface RouteFixture {
  method: string;
  path: string;
  status?: number;
  body?: unknown;
}

function makeFetch(routes: RouteFixture[]) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url =
      String(input)
        .replace(/^https?:\/\/[^/]+/, '')
        .split('?')[0] ?? '';
    const method = (init?.method ?? 'GET').toUpperCase();
    const match = routes.find((r) => r.path === url && r.method === method);
    if (!match) {
      return new Response(JSON.stringify({ error: { code: 'not_found', message: url } }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(match.body === undefined ? null : JSON.stringify(match.body), {
      status: match.status ?? 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
}

// RowActions reads `(min-width: 768px)` via useMediaQuery — force the desktop
// inline-button layout (precedent: RowActions.test.tsx, RentTracker.test.tsx)
// so the move buttons are queryable without going through the mobile sheet.
function stubDesktopViewport() {
  vi.stubGlobal('matchMedia', (query: string): MediaQueryList => {
    return {
      matches: query === '(min-width: 768px)',
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    } as MediaQueryList;
  });
}

function renderWithProviders(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={qc}>
        <ToastProvider>
          {ui}
          <ToastViewport />
        </ToastProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

function renderMoneyReview() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/money/review']}>
          <Routes>
            <Route path="/money/review" element={<MoneyReview />} />
          </Routes>
        </MemoryRouter>
        <ToastViewport />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

type FetchMock = ReturnType<typeof makeFetch>;

function callsFor(fetchMock: FetchMock, method: string, path: string) {
  return fetchMock.mock.calls.filter(([input, init]) => {
    const url = String(input).split('?')[0] ?? '';
    return url.endsWith(path) && (init?.method ?? 'GET').toUpperCase() === method;
  });
}

function requestedPaths(fetchMock: FetchMock) {
  return fetchMock.mock.calls.map(([input]) => String(input).split('?')[0] ?? '');
}

const settingsRoutes: RouteFixture[] = [
  { method: 'GET', path: '/api/v1/settings/account', body: account },
  { method: 'GET', path: '/api/v1/settings/me', body: ownerMe },
  { method: 'GET', path: '/api/v1/integrations', body: [] },
  { method: 'GET', path: '/api/v1/bank-accounts', body: bankAccounts },
  {
    method: 'PUT',
    path: '/api/v1/bank-accounts/ba1',
    body: { ...bankAccounts.bankAccounts[0], side: 'home' },
  },
];

const reviewRoutes: RouteFixture[] = [
  { method: 'GET', path: '/api/v1/transactions/review', body: reviewQueue },
  { method: 'GET', path: '/api/v1/categories', body: [] },
  { method: 'GET', path: '/api/v1/properties', body: [] },
  { method: 'GET', path: '/api/v1/transactions/bank-discrepancies', body: { items: [] } },
  { method: 'GET', path: '/api/v1/settings/me', body: ownerMe },
  { method: 'GET', path: '/api/v1/home/space', body: homeSpace },
  {
    method: 'POST',
    path: '/api/v1/transactions/tx-bank/move',
    body: { transactionId: 'tx-bank', movedTo: 'home' },
  },
];

beforeEach(() => {
  useAuthMock.mockReturnValue(demoAuth);
  memory.clear();
  resetAccountModeForTests();
});

afterEach(() => {
  vi.unstubAllGlobals();
  memory.clear();
  resetAccountModeForTests();
});

describe('Settings → Bank accounts', () => {
  it('lists each bank account with its side', async () => {
    const fetchMock = makeFetch(settingsRoutes);
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(<Settings />);

    await screen.findByRole('region', { name: 'Bank accounts' });

    const checking = screen.getByLabelText('Everyday Checking ••1234') as HTMLSelectElement;
    const visa = screen.getByLabelText('Visa ••9876') as HTMLSelectElement;
    expect(checking.value).toBe('rental');
    expect(visa.value).toBe('home');
  });

  it('saves a new side and confirms it in a toast', async () => {
    const fetchMock = makeFetch(settingsRoutes);
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(<Settings />);

    await screen.findByRole('region', { name: 'Bank accounts' });
    const checking = screen.getByLabelText('Everyday Checking ••1234');
    fireEvent.change(checking, { target: { value: 'home' } });

    await waitFor(() => {
      const puts = callsFor(fetchMock, 'PUT', '/bank-accounts/ba1');
      expect(puts.length).toBeGreaterThan(0);
      expect(JSON.parse(String(puts[0]?.[1]?.body))).toEqual({ side: 'home' });
    });

    await screen.findByText(/new transactions go to Home/);
  });

  it('disables the pickers until Home is set up', async () => {
    const fetchMock = makeFetch(
      settingsRoutes.map((r) =>
        r.path === '/api/v1/bank-accounts'
          ? {
              method: 'GET',
              path: '/api/v1/bank-accounts',
              body: { ...bankAccounts, homeSpaceExists: false },
            }
          : r,
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(<Settings />);

    await screen.findByRole('region', { name: 'Bank accounts' });

    const checking = screen.getByLabelText('Everyday Checking ••1234') as HTMLSelectElement;
    const visa = screen.getByLabelText('Visa ••9876') as HTMLSelectElement;
    expect(checking).toBeDisabled();
    expect(visa).toBeDisabled();
    expect(screen.getByText(/Switch to Home once to set it up/)).toBeInTheDocument();
  });

  it('is hidden for a member', async () => {
    const fetchMock = makeFetch(
      settingsRoutes.map((r) =>
        r.path === '/api/v1/settings/me'
          ? { method: 'GET', path: '/api/v1/settings/me', body: memberMe }
          : r,
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(<Settings />);

    await screen.findByRole('region', { name: 'Account' });
    expect(screen.queryByRole('region', { name: 'Bank accounts' })).toBeNull();
  });

  it('has no axe violations', async () => {
    const fetchMock = makeFetch(settingsRoutes);
    vi.stubGlobal('fetch', fetchMock);
    const { container } = renderWithProviders(<Settings />);

    await screen.findByRole('region', { name: 'Bank accounts' });

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });
});

describe('Settings on the Home side', () => {
  it('shows the shared-settings note instead of the Rental-only sections', async () => {
    setAccountMode('home');
    const fetchMock = makeFetch(settingsRoutes);
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(<Settings />);

    await screen.findByText(/managed on the Rental side/);

    expect(screen.queryByRole('region', { name: 'Integrations' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Team' })).toBeNull();
    await screen.findByRole('region', { name: 'Bank accounts' });

    expect(requestedPaths(fetchMock).some((p) => p.endsWith('/integrations'))).toBe(false);
  });
});

describe('Move to Home', () => {
  it('moves a row to Home from the review queue', async () => {
    stubDesktopViewport();
    const fetchMock = makeFetch(reviewRoutes);
    vi.stubGlobal('fetch', fetchMock);
    renderMoneyReview();

    fireEvent.click(await screen.findByRole('button', { name: /Move to Home/ }));

    await screen.findByText(/Moved “CON EDISON” to Home/);
    expect(callsFor(fetchMock, 'POST', '/transactions/tx-bank/move').length).toBeGreaterThan(0);
  });

  it('offers Move to Rental on the Home side', async () => {
    stubDesktopViewport();
    setAccountMode('home');
    const fetchMock = makeFetch(reviewRoutes);
    vi.stubGlobal('fetch', fetchMock);
    renderMoneyReview();

    await screen.findByRole('button', { name: /Move to Rental/ });
  });

  it('offers no move without a home space', async () => {
    stubDesktopViewport();
    const fetchMock = makeFetch(
      reviewRoutes.map((r) =>
        r.path === '/api/v1/home/space'
          ? { method: 'GET', path: '/api/v1/home/space', body: { homeSpace: null } }
          : r,
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    renderMoneyReview();

    await screen.findByText('CON EDISON');
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    expect(screen.queryByRole('button', { name: /Move to/ })).toBeNull();
  });
});
