// "Which side?" (HM-34) — the shared bank inbox. A row pulled from an account
// shared with a co-owner arrives on neither side's ledger until the owner says
// where it belongs; this is the only surface that can, and it works from either
// side (GET /bank-inbox returns the same list either way).
//
// A11y: the type is named in text beside the signed amount, never carried by
// the +/- glyph alone, and every side button names the row it will move.
import { formatUsd, type BankInboxItem } from '@hearth/shared';
import { useState } from 'react';
import { ApiClientError } from '../api/client';
import { useBankInbox, useRouteBankInboxItem } from '../api/queries';
import { PageHeader } from '../components/shell/PageHeader';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorNotice } from '../components/ui/ErrorNotice';
import { Skeleton } from '../components/ui/Skeleton';
import { useToast } from '../components/ui/Toast';
import { formatDate } from '../lib/format';
import { usePageTitle } from '../lib/usePageTitle';
import { usePermissions } from '../lib/usePermissions';

type Side = 'rental' | 'home';

const SIDES: Array<{ side: Side; label: string }> = [
  { side: 'rental', label: 'Rental' },
  { side: 'home', label: 'Home' },
];

export function WhichSidePage() {
  usePageTitle('Which side?');
  const { isOwner, loading: permissionsLoading } = usePermissions();
  // Wait for the role: usePermissions reads as owner until /settings/me lands.
  const inbox = useBankInbox(isOwner && !permissionsLoading);
  const route = useRouteBankInboxItem();
  const { toast } = useToast();
  // Which row is mid-flight, so only that row's buttons disable and only the
  // clicked one spins — a shared mutation can't tell the two buttons apart.
  const [pending, setPending] = useState<{ id: string; side: Side } | null>(null);

  function send(item: BankInboxItem, side: Side) {
    setPending({ id: item.id, side });
    route.mutate({ id: item.id, side }, {
      onSuccess: () => {
        setPending(null);
        toast(
          `Sent “${item.description}” to ${side === 'home' ? 'Home' : 'Rental'}. Review it there.`,
          'positive',
        );
      },
      onError: (err) => {
        setPending(null);
        toast(
          err instanceof ApiClientError
            ? err.message
            : "Couldn't route that transaction. Try again.",
          'danger',
        );
      },
    });
  }

  const items = inbox.data?.items ?? [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Which side?"
        description="Transactions from a shared bank account that we couldn't place. Pick the side each belongs to — it lands in that side's review queue, and we'll remember the vendor next time."
        breadcrumbs={[{ label: 'Money', to: '/money' }, { label: 'Which side?' }]}
      />
      {!isOwner ? (
        <Card className="px-4 py-3">
          <p className="text-sm text-ink-muted">
            Only the account owner can sort shared bank transactions.
          </p>
        </Card>
      ) : permissionsLoading || inbox.isPending ? (
        <Skeleton className="h-64" />
      ) : inbox.isError ? (
        <ErrorNotice error={inbox.error} onRetry={() => void inbox.refetch()} />
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            title="All sorted"
            body="New shared transactions that need a side will show up here."
          />
        </Card>
      ) : (
        <Card flush className="overflow-hidden">
          <ul className="divide-y divide-border">
            {items.map((item) => {
              const rowBusy = pending?.id === item.id;
              return (
                <li
                  key={item.id}
                  className="flex flex-col gap-3 px-4 py-3 md:flex-row md:items-center md:gap-4"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink">{item.description}</p>
                    <p className="text-xs text-ink-muted">
                      {formatDate(item.date)}
                      {item.vendor ? ` · ${item.vendor}` : ''}
                      {item.bankAccountName
                        ? ` · ${item.bankAccountName}${item.bankAccountMask ? ` ••${item.bankAccountMask}` : ''}`
                        : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 md:flex-nowrap md:justify-end">
                    {/* The sign alone is a color/glyph cue — the word says it too. */}
                    <span className="text-sm font-semibold text-ink">
                      <span className="sr-only">
                        {item.type === 'income' ? 'Income' : 'Expense'}:{' '}
                      </span>
                      {item.type === 'income' ? '+' : '−'}
                      {formatUsd(item.amountCents)}
                    </span>
                    <div className="flex items-center gap-1">
                      {SIDES.map(({ side, label }) => (
                        <Button
                          key={side}
                          variant="secondary"
                          busy={pending?.id === item.id && pending.side === side}
                          disabled={rowBusy}
                          aria-label={`Send ${item.description} to ${label}`}
                          onClick={() => send(item, side)}
                        >
                          {label}
                        </Button>
                      ))}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}
