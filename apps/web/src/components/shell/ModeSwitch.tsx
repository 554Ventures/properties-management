// Rental | Home segmented control (docs/PLAN-MYHOME.md §4). Switching clears
// every cached query (the two sides are different accounts on the API) and
// lands on the side's dashboard. The first switch to Home creates the home
// space. Owner-only in v1 — members have no Home access, so they never see it.
//
// A11y: two toggle buttons in a labelled group; the active side is conveyed by
// aria-pressed and a check mark + bold weight, never by color alone.
import type { AccountMode } from '@hearth/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useBankInbox, useCreateHomeSpace } from '../../api/queries';
import { cx } from '../../lib/cx';
import { useHomeEnabled } from '../../lib/useHomeEnabled';
import { usePermissions } from '../../lib/usePermissions';
import { setAccountMode, useAccountMode } from '../../state/accountMode';
import { useToast } from '../ui/Toast';
import { IconCheck } from '../ui/icons';

const SIDES: Array<{ mode: AccountMode; label: string }> = [
  { mode: 'rental', label: 'Rental' },
  { mode: 'home', label: 'Home' },
];

export function ModeSwitch({
  className,
  onSwitched,
}: {
  className?: string;
  onSwitched?: () => void;
}) {
  const mode = useAccountMode();
  const { isOwner, loading: permissionsLoading } = usePermissions();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { toast } = useToast();
  const createHomeSpace = useCreateHomeSpace();
  const homeEnabled = useHomeEnabled();
  // Owner-only: the shared bank inbox is the same list from either side, so
  // this counts what's waiting to be sorted. Called before the early return
  // below so hook order stays stable.
  // Wait for the role: usePermissions reads as owner until /settings/me lands.
  const inbox = useBankInbox(isOwner && !permissionsLoading && homeEnabled);
  const [busy, setBusy] = useState(false);

  // Members can't reach the Home side, and the Home tab is an opt-in setting
  // (AccountSettings.homeEnabled) that hides the switch while it's off; on it
  // already (e.g. a stale stored mode), still render so they can get back.
  if ((!isOwner || !homeEnabled) && mode === 'rental') return null;

  async function switchTo(next: AccountMode) {
    if (next === mode || busy) return;
    setBusy(true);
    try {
      // Idempotent: returns the existing home space after the first time.
      if (next === 'home') await createHomeSpace.mutateAsync();
      await qc.cancelQueries();
      qc.clear();
      setAccountMode(next);
      navigate('/');
      onSwitched?.();
    } catch {
      toast("Couldn't open the Home side. Try again.", 'danger');
    } finally {
      setBusy(false);
    }
  }

  const pending = inbox.data?.total ?? 0;

  return (
    <div className={className}>
      <div
        role="group"
        aria-label="Account side"
        className="grid grid-cols-2 gap-1 rounded-md bg-surface-sunken p-1"
      >
        {SIDES.map(({ mode: side, label }) => {
          const active = side === mode;
          return (
            <button
              key={side}
              type="button"
              aria-pressed={active}
              disabled={busy}
              onClick={() => void switchTo(side)}
              className={cx(
                'flex items-center justify-center gap-1.5 rounded px-2 py-1.5 text-sm transition-colors duration-fast disabled:opacity-60',
                active
                  ? 'bg-surface font-semibold text-ink shadow-sm'
                  : 'font-medium text-ink-muted hover:text-ink',
              )}
            >
              {active && <IconCheck size={14} />}
              {label}
            </button>
          );
        })}
      </div>
      {/* The inbox is owner-only on the API, so members never fetch it and
          never see this link — the count is the only reason to leave the
          current side, and it has to name itself in words. */}
      {isOwner && pending > 0 && (
        <Link
          to="/which-side"
          onClick={onSwitched}
          aria-label={`Which side? ${pending} bank transaction${pending === 1 ? '' : 's'} to sort`}
          className={cx(
            'mt-1.5 flex w-full items-center justify-between rounded px-2 py-1 text-xs font-medium',
            'text-ink-muted transition-colors duration-fast hover:bg-surface-sunken hover:text-ink',
          )}
        >
          Which side?
          <span className="rounded-full bg-brand px-1.5 text-xs font-semibold text-ink-on-brand">
            {pending}
          </span>
        </Link>
      )}
    </div>
  );
}
