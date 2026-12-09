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
import { useNavigate } from 'react-router';
import { useCreateHomeSpace } from '../../api/queries';
import { cx } from '../../lib/cx';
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
  const { isOwner } = usePermissions();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { toast } = useToast();
  const createHomeSpace = useCreateHomeSpace();
  const [busy, setBusy] = useState(false);

  // Members can't reach the Home side; on it already (e.g. a stale stored
  // mode), still render so they can get back.
  if (!isOwner && mode === 'rental') return null;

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

  return (
    <div
      role="group"
      aria-label="Account side"
      className={cx('grid grid-cols-2 gap-1 rounded-md bg-surface-sunken p-1', className)}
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
  );
}
