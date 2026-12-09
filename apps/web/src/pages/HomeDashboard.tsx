// The Home side's dashboard (docs/PLAN-MYHOME.md §4): value, mortgage balance
// and equity for the house the owner lives in, plus the review queue. Before
// the house is entered it shows a set-up prompt instead.
import { formatUsdWhole } from '@hearth/shared';
import { Link } from 'react-router';
import { useHomeSummary } from '../api/queries';
import { PageHeader } from '../components/shell/PageHeader';
import { buttonClasses } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorNotice } from '../components/ui/ErrorNotice';
import { KpiTile, KpiTileSkeleton } from '../components/ui/KpiTile';
import { IconHome, IconPlus } from '../components/ui/icons';
import { formatDate } from '../lib/format';
import { usePageTitle } from '../lib/usePageTitle';

export function HomeDashboard() {
  usePageTitle('Home');
  const summary = useHomeSummary();
  const data = summary.data;
  const profile = data?.profile;
  const title = profile ? (profile.nickname ?? profile.addressLine1) : 'Your home';

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={title}
        description={profile ? `${profile.city}, ${profile.state} · Home side` : 'Home side'}
        actions={
          <Link to="/money/new" className={buttonClasses('primary')}>
            <IconPlus size={16} />
            Add transaction
          </Link>
        }
      />

      {summary.isError ? (
        <ErrorNotice error={summary.error} onRetry={() => void summary.refetch()} />
      ) : summary.isPending ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <KpiTileSkeleton key={i} />
          ))}
        </div>
      ) : !profile ? (
        <EmptyState
          icon={<IconHome size={24} />}
          title="Add your home"
          body="Enter the house you live in to track its value, mortgage and equity, separate from your rentals."
          action={
            <Link to="/home/profile" className={buttonClasses('primary')}>
              Set up my home
            </Link>
          }
        />
      ) : (
        <section
          aria-label="Home at a glance"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <KpiTile
            label="Home value"
            value={data.valueCents === null ? '—' : formatUsdWhole(data.valueCents)}
            ariaLabel={
              data.valueCents === null
                ? 'Home value, not entered yet'
                : `Home value, ${formatUsdWhole(data.valueCents)}${valueNote(data.valueSource, data.valueAsOf)}`
            }
          >
            <p className="text-xs text-ink-muted">
              {valueNote(data.valueSource, data.valueAsOf, true)}
            </p>
          </KpiTile>
          <KpiTile
            label="Mortgage balance"
            value={formatUsdWhole(data.mortgageBalanceCents)}
            ariaLabel={`Mortgage balance, ${formatUsdWhole(data.mortgageBalanceCents)} across ${data.mortgageCount} ${data.mortgageCount === 1 ? 'loan' : 'loans'}`}
          >
            <p className="text-xs text-ink-muted">
              {data.mortgageCount === 0
                ? 'No mortgage added'
                : `${data.mortgageCount} ${data.mortgageCount === 1 ? 'loan' : 'loans'}`}
            </p>
          </KpiTile>
          <KpiTile
            label="Equity"
            value={data.equityCents === null ? '—' : formatUsdWhole(data.equityCents)}
            ariaLabel={
              data.equityCents === null
                ? 'Equity, needs a home value'
                : `Equity, ${formatUsdWhole(data.equityCents)}`
            }
          >
            <p className="text-xs text-ink-muted">Value minus mortgage balance</p>
          </KpiTile>
          <KpiTile
            label="To review"
            value={String(data.pendingReviewCount)}
            ariaLabel={`${data.pendingReviewCount} transactions to review`}
          >
            {data.pendingReviewCount > 0 ? (
              <Link to="/money/review" className="text-xs font-medium text-brand hover:underline">
                Review transactions
              </Link>
            ) : (
              <p className="text-xs text-ink-muted">All caught up</p>
            )}
          </KpiTile>
        </section>
      )}
    </div>
  );
}

function valueNote(
  source: 'valuation' | 'purchase_price' | null,
  asOf: string | null,
  visible = false,
): string {
  if (source === null) return visible ? 'Add a purchase price or valuation' : '';
  const label = source === 'valuation' ? 'Latest valuation' : 'Purchase price';
  const date = asOf ? ` · ${formatDate(asOf)}` : '';
  return visible
    ? `${label}${date}`
    : `, ${label.toLowerCase()}${asOf ? ` as of ${formatDate(asOf)}` : ''}`;
}
