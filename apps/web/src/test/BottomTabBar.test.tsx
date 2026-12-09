// Mobile bottom tab bar: the 5 primary tabs are always visible, and the "More"
// sheet reveals every overflow destination so nothing in the desktop sidebar is
// unreachable on mobile.
import { fireEvent, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { BottomTabBar } from '../components/shell/BottomTabBar';
import { ToastProvider } from '../components/ui/Toast';

// The More sheet carries the Rental | Home switch, which reads the current
// user (owner-only) — a query client and a stubbed /settings/me back it.
vi.stubGlobal(
  'fetch',
  vi.fn(
    async () => new Response(JSON.stringify({ role: 'owner', permissions: [] }), { status: 200 }),
  ),
);

function renderBar(initialPath = '/', onFeedbackClick?: () => void) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <MemoryRouter initialEntries={[initialPath]}>
          <BottomTabBar onFeedbackClick={onFeedbackClick} />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('BottomTabBar', () => {
  it('shows the five primary tabs and hides overflow destinations until "More" is opened', () => {
    renderBar();

    // Primary destination tabs + the quick-add link are always visible.
    for (const label of ['Home', 'Money', 'Add', 'Rent']) {
      expect(screen.getByRole('link', { name: label })).toBeTruthy();
    }
    expect(screen.getByRole('button', { name: 'More' })).toBeTruthy();

    // Overflow destinations are not in the DOM before opening the sheet.
    expect(screen.queryByRole('link', { name: 'Properties' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Documents' })).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens a labelled dialog exposing all overflow destinations + Settings', async () => {
    renderBar();

    fireEvent.click(screen.getByRole('button', { name: 'More' }));

    const dialog = await screen.findByRole('dialog', { name: 'More menu' });
    for (const label of ['Properties', 'Maintenance', 'Documents', 'Reports & Tax', 'Settings']) {
      expect(within(dialog).getByRole('link', { name: new RegExp(label) })).toBeTruthy();
    }

    // No axe violations in the open sheet.
    const results = await axe.run(dialog, { rules: { 'color-contrast': { enabled: false } } });
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });

  it('marks the "More" tab expanded while the sheet is open and collapses on close', async () => {
    renderBar();
    const moreButton = screen.getByRole('button', { name: 'More' });
    expect(moreButton).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(moreButton);
    await screen.findByRole('dialog');
    expect(moreButton).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Close menu' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'More' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('shows "Send feedback" in the More sheet, closes the sheet, and fires the callback', async () => {
    const onFeedbackClick = vi.fn();
    renderBar('/', onFeedbackClick);

    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    const dialog = await screen.findByRole('dialog', { name: 'More menu' });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Send feedback' }));
    // The sheet closes first — the feedback modal (mounted in AppShell) takes
    // over focus from a closed sheet, not a still-open one.
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onFeedbackClick).toHaveBeenCalledTimes(1);
  });

  it('omits the "Send feedback" entry when no onFeedbackClick is passed', async () => {
    renderBar();

    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    const dialog = await screen.findByRole('dialog', { name: 'More menu' });
    expect(within(dialog).queryByRole('button', { name: 'Send feedback' })).toBeNull();
  });
});
