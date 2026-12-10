// Home mode, sprint 2 (docs/sprints/home-mode-sprint-2.md): the stored side,
// the X-Account-Mode header, the Rental | Home switch, the mode-aware menu and
// the rental-only route guard.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api/client';
import { HomeDisabledGuard } from '../components/shell/AppShell';
import { SideNav } from '../components/shell/SideNav';
import { ToastProvider } from '../components/ui/Toast';
import { RentalOnly } from '../router';
import {
  ACCOUNT_MODE_STORAGE_KEY,
  getAccountMode,
  isHomeHost,
  resetAccountModeForTests,
  setAccountMode,
} from '../state/accountMode';

// This jsdom build has no localStorage; give the store a real one.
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

type Call = { url: string; method: string; mode: string | null };
let calls: Call[];
let role: 'owner' | 'member';
let homeEnabled: boolean;
let homeDisabled403: boolean;

function stubFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      calls.push({ url, method: init.method ?? 'GET', mode: headers.get('x-account-mode') });
      if (homeDisabled403 && headers.get('x-account-mode') === 'home') {
        return new Response(
          JSON.stringify({
            error: {
              code: 'home_disabled',
              message: 'The Home side is turned off for this account.',
            },
          }),
          { status: 403 },
        );
      }
      const body = url.endsWith('/settings/me')
        ? { role, permissions: [] }
        : url.endsWith('/settings/account')
          ? { homeEnabled }
          : url.endsWith('/home/space')
            ? {
                id: 'h1',
                parentAccountId: 'a1',
                name: 'My Home',
                createdAt: '2026-12-09T00:00:00.000Z',
              }
            : {};
      return new Response(JSON.stringify(body), { status: 200 });
    }),
  );
}

beforeEach(() => {
  calls = [];
  role = 'owner';
  homeEnabled = true;
  homeDisabled403 = false;
  window.localStorage.removeItem(ACCOUNT_MODE_STORAGE_KEY);
  resetAccountModeForTests();
  stubFetch();
});

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.removeItem(ACCOUNT_MODE_STORAGE_KEY);
  resetAccountModeForTests();
});

function renderNav(qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/money']}>
          <SideNav />
          <Routes>
            <Route path="/" element={<p>dashboard page</p>} />
            <Route path="/money" element={<p>money page</p>} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('account mode store + header', () => {
  it('sends no mode header on the Rental side and x-account-mode: home on Home', async () => {
    await api.get('/properties');
    setAccountMode('home');
    await api.get('/properties');
    expect(calls.map((c) => c.mode)).toEqual([null, 'home']);
  });

  it('pins the home-space calls to the Rental side even while on Home', async () => {
    setAccountMode('home');
    await api.getRental('/home/space');
    await api.postRental('/home/space');
    expect(calls.map((c) => c.mode)).toEqual(['rental', 'rental']);
  });

  it('remembers the side across reloads and ignores junk in storage', () => {
    setAccountMode('home');
    resetAccountModeForTests();
    expect(getAccountMode()).toBe('home');
    window.localStorage.setItem(ACCOUNT_MODE_STORAGE_KEY, 'office');
    resetAccountModeForTests();
    expect(getAccountMode()).toBe('rental');
  });

  it('treats the myhome. alias as the Home side', () => {
    expect(isHomeHost('myhome.554properties.com')).toBe(true);
    expect(isHomeHost('app.554properties.com')).toBe(false);
  });
});

describe('Rental | Home switch', () => {
  it('creates the home space on the first switch, clears the cache and lands on the dashboard', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(['properties'], [{ id: 'rental-only' }]);
    renderNav(qc);

    const group = await screen.findByRole('group', { name: 'Account side' });
    const rental = within(group).getByRole('button', { name: 'Rental' });
    expect(rental).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(within(group).getByRole('button', { name: 'Home' }));

    await screen.findByText('dashboard page');
    expect(getAccountMode()).toBe('home');
    expect(qc.getQueryData(['properties'])).toBeUndefined();
    const create = calls.find((c) => c.method === 'POST' && c.url.endsWith('/home/space'));
    expect(create?.mode).toBe('rental');
    expect(within(group).getByRole('button', { name: 'Home' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('switches the menu: Home has "My home", no Properties or Rent Collection', async () => {
    setAccountMode('home');
    renderNav();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'My home' })).toBeInTheDocument();
    expect(within(nav).queryByRole('link', { name: 'Properties' })).toBeNull();
    expect(within(nav).queryByRole('link', { name: 'Rent Collection' })).toBeNull();
  });

  it('hides the switch from members on the Rental side', async () => {
    role = 'member';
    renderNav();
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/settings/me'))).toBe(true));
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Account side' })).toBeNull());
  });

  it('hides the switch on the Rental side while the Home tab is off', async () => {
    homeEnabled = false;
    renderNav();
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/settings/account'))).toBe(true));
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Account side' })).toBeNull());
  });

  it('has no axe violations', async () => {
    const { container } = renderNav();
    await screen.findByRole('group', { name: 'Account side' });
    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });
});

describe('Home tab turned off', () => {
  it('sends a stale Home side back to Rental', async () => {
    homeDisabled403 = true;
    setAccountMode('home');
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ToastProvider>
          <MemoryRouter initialEntries={['/money']}>
            <HomeDisabledGuard />
            <Routes>
              <Route path="/" element={<p>dashboard page</p>} />
              <Route path="/money" element={<p>money page</p>} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>,
    );
    await screen.findByText('dashboard page');
    expect(getAccountMode()).toBe('rental');
  });
});

describe('rental-only routes', () => {
  it('sends the Home side back to its dashboard', () => {
    setAccountMode('home');
    render(
      <MemoryRouter initialEntries={['/rent']}>
        <Routes>
          <Route path="/" element={<p>home dashboard</p>} />
          <Route
            path="/rent"
            element={
              <RentalOnly>
                <p>rent tracker</p>
              </RentalOnly>
            }
          />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('home dashboard')).toBeInTheDocument();
    expect(screen.queryByText('rent tracker')).toBeNull();
  });
});
