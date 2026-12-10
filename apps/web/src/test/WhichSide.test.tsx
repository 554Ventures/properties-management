// HM-35 — the "Which side?" inbox, the ModeSwitch badge and the wrong-side chip.
//
// Three surfaces over one shared inbox query:
//   1. WhichSidePage — the row list, the signed amount, the two side buttons
//      and the owner-only gating.
//   2. ModeSwitch — the "Which side? N bank transaction(s) to sort" link.
//   3. MoneyReview — the "wrong side?" chip on a row routed from memory.
import type { BankInboxResponse, ReviewQueueItem, ReviewQueueResponse } from '@hearth/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ModeSwitch } from '../components/shell/ModeSwitch';
import { ToastProvider, ToastViewport } from '../components/ui/Toast';
import { formatDate } from '../lib/format';
import { MoneyReview } from '../pages/MoneyReview';
import { WhichSidePage } from '../pages/WhichSidePage';
import { resetAccountModeForTests, setAccountMode } from '../state/accountMode';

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

const ownerMe = { userId: null, role: 'owner', permissions: [] };
const memberMe = { userId: null, role: 'member', permissions: [] };

const homeSpace = {
  homeSpace: {
    id: 'h1',
    parentAccountId: 'acc1',
    name: 'My Home',
    createdAt: '2026-12-09T00:00:00.000Z',
  },
};

const inbox: BankInboxResponse = {
  total: 2,
  items: [
    {
      id: 'ib1',
      date: '2026-11-20T12:00:00.000Z',
      amountCents: 8800,
      type: 'expense',
      description: 'CON EDISON',
      vendor: 'Con Edison',
      bankAccountName: 'Everyday Checking',
      bankAccountMask: '1234',
    },
    {
      id: 'ib2',
      date: '2026-11-18T12:00:00.000Z',
      amountCents: 115000,
      type: 'income',
      description: 'ZELLE FROM J SMITH',
      vendor: null,
      bankAccountName: 'Everyday Checking',
      bankAccountMask: '1234',
    },
  ],
};

const emptyInbox: BankInboxResponse = { total: 0, items: [] };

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
// inline-button layout so the move buttons are queryable without the mobile sheet.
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

function inboxRoutes(body: BankInboxResponse, me = ownerMe): RouteFixture[] {
  return [
    { method: 'GET', path: '/api/v1/settings/me', body: me },
    { method: 'GET', path: '/api/v1/settings/account', body: { homeEnabled: true } },
    { method: 'GET', path: '/api/v1/bank-inbox', body },
    {
      method: 'POST',
      path: '/api/v1/bank-inbox/ib1/route',
      body: { transactionId: 't-new', routedTo: 'home' },
    },
  ];
}

function reviewItem(id: string, sharedRouteReason: 'memory' | null): ReviewQueueItem {
  return {
    id,
    accountId: 'acc1',
    propertyId: null,
    unitId: null,
    categoryId: null,
    date: '2026-11-20T12:00:00.000Z',
    amountCents: 8800,
    type: 'expense',
    description: 'CON EDISON',
    vendor: 'Con Edison',
    source: 'bank',
    status: 'pending_review',
    classification: null,
    aiSuggestedCategoryId: null,
    aiConfidence: null,
    receiptUrl: null,
    createdAt: '2026-11-20T12:00:00.000Z',
    updatedAt: '2026-11-20T12:00:00.000Z',
    aiSuggestedCategoryName: null,
    rentMatch: null,
    sharedRouteReason,
  };
}

const reviewQueue: ReviewQueueResponse = {
  items: [reviewItem('tx-mem', 'memory'), reviewItem('tx-plain', null)],
  nextCursor: null,
  total: 2,
};

const reviewRoutes: RouteFixture[] = [
  { method: 'GET', path: '/api/v1/transactions/review', body: reviewQueue },
  { method: 'GET', path: '/api/v1/categories', body: [] },
  { method: 'GET', path: '/api/v1/properties', body: [] },
  { method: 'GET', path: '/api/v1/transactions/bank-discrepancies', body: { items: [] } },
  { method: 'GET', path: '/api/v1/settings/me', body: ownerMe },
  { method: 'GET', path: '/api/v1/home/space', body: homeSpace },
  {
    method: 'POST',
    path: '/api/v1/transactions/tx-mem/move',
    body: { transactionId: 'tx-mem', movedTo: 'rental' },
  },
];

beforeEach(() => {
  useAuthMock.mockReturnValue(demoAuth);
  memory.clear();
  resetAccountModeForTests();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  memory.clear();
  resetAccountModeForTests();
});

describe('Which side? inbox', () => {
  it('lists each row with its bank account, signed amount and both side buttons', async () => {
    const fetchMock = makeFetch(inboxRoutes(inbox));
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(<WhichSidePage />);

    await screen.findByText('CON EDISON');
    await screen.findByText('ZELLE FROM J SMITH');

    expect(screen.getByText(new RegExp(formatDate(inbox.items[0]!.date)))).toBeInTheDocument();
    expect(screen.getAllByText(/Everyday Checking ••1234/)).toHaveLength(2);
    expect(screen.getByText(/Con Edison/)).toBeInTheDocument();
    expect(screen.getByText('−$88.00')).toBeInTheDocument();
    expect(screen.getByText('+$1,150.00')).toBeInTheDocument();
    expect(screen.getByText(/Expense:/)).toBeInTheDocument();
    expect(screen.getByText(/Income:/)).toBeInTheDocument();

    expect(screen.getByRole('button', { name: 'Send CON EDISON to Rental' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send CON EDISON to Home' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Send ZELLE FROM J SMITH to Rental' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Send ZELLE FROM J SMITH to Home' }),
    ).toBeInTheDocument();
  });

  it('sends a row to Home and confirms it in a toast', async () => {
    const fetchMock = makeFetch(inboxRoutes(inbox));
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(<WhichSidePage />);

    fireEvent.click(await screen.findByRole('button', { name: 'Send CON EDISON to Home' }));

    await screen.findByText('Sent “CON EDISON” to Home. Review it there.');
    await waitFor(() => {
      const posts = callsFor(fetchMock, 'POST', '/bank-inbox/ib1/route');
      expect(posts.length).toBeGreaterThan(0);
      expect(JSON.parse(String(posts[0]?.[1]?.body))).toEqual({ side: 'home' });
    });
  });

  it('shows "All sorted" when the inbox is empty', async () => {
    const fetchMock = makeFetch(inboxRoutes(emptyInbox));
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(<WhichSidePage />);

    await screen.findByText('All sorted');
    expect(screen.queryByRole('button', { name: /^Send / })).toBeNull();
  });

  it('shows the owner-only note for a member and never requests the inbox', async () => {
    const fetchMock = makeFetch(inboxRoutes(inbox, memberMe));
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(<WhichSidePage />);

    await screen.findByText(/Only the account owner can sort shared bank transactions/);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    expect(requestedPaths(fetchMock).some((p) => p.endsWith('/bank-inbox'))).toBe(false);
  });

  it('has no axe violations', async () => {
    const fetchMock = makeFetch(inboxRoutes(inbox));
    vi.stubGlobal('fetch', fetchMock);
    const { container } = renderWithProviders(<WhichSidePage />);

    await screen.findByText('CON EDISON');

    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });
});

describe('ModeSwitch badge', () => {
  it('links to the inbox with a plural count for an owner', async () => {
    const fetchMock = makeFetch(inboxRoutes(inbox));
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(<ModeSwitch />);

    await screen.findByRole('link', { name: 'Which side? 2 bank transactions to sort' });
    const link = screen.getByRole('link', { name: 'Which side? 2 bank transactions to sort' });
    expect(link).toHaveAttribute('href', '/which-side');
  });

  it('names the badge in the singular and hides it when nothing is waiting', async () => {
    const one = makeFetch(inboxRoutes({ total: 1, items: [inbox.items[0]!] }));
    vi.stubGlobal('fetch', one);
    renderWithProviders(<ModeSwitch />);

    await screen.findByRole('link', { name: 'Which side? 1 bank transaction to sort' });
    cleanup();

    const zero = makeFetch(inboxRoutes(emptyInbox));
    vi.stubGlobal('fetch', zero);
    renderWithProviders(<ModeSwitch />);

    await waitFor(() => expect(zero).toHaveBeenCalled());
    expect(screen.queryByRole('link', { name: /Which side\?/ })).toBeNull();
  });

  it('renders nothing for a member on the Rental side and never asks for the inbox', async () => {
    const fetchMock = makeFetch(inboxRoutes(inbox, memberMe));
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(<ModeSwitch />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    expect(screen.queryByRole('group', { name: 'Account side' })).toBeNull();
    expect(screen.queryByRole('link', { name: /Which side\?/ })).toBeNull();
    expect(requestedPaths(fetchMock).some((p) => p.endsWith('/bank-inbox'))).toBe(false);
  });
});

describe('MoneyReview wrong-side chip', () => {
  it('names the remembered side and moves the row to Rental', async () => {
    stubDesktopViewport();
    setAccountMode('home');
    const fetchMock = makeFetch(reviewRoutes);
    vi.stubGlobal('fetch', fetchMock);
    renderMoneyReview();

    await screen.findByText(/wrong side\?/);
    expect(screen.getAllByText(/wrong side\?/)).toHaveLength(1);
    expect(
      screen.getByText(/Routed to Home because you sent this vendor there before/),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Move to Rental' }));

    await waitFor(() => {
      const posts = callsFor(fetchMock, 'POST', '/transactions/tx-mem/move');
      expect(posts.length).toBeGreaterThan(0);
    });
    await screen.findByText(/Moved “CON EDISON” to Rental/);
  });
});
