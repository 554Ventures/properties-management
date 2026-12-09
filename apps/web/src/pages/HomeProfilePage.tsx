// "My home" — the house profile on the Home side (docs/PLAN-MYHOME.md §4).
// The first save creates the house; later saves edit it (PUT /home/profile).
import type { HomeProfile, HomeProfileInput } from '@hearth/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { useHomeProfile, useSaveHomeProfile } from '../api/queries';
import { PageHeader } from '../components/shell/PageHeader';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { ErrorNotice } from '../components/ui/ErrorNotice';
import { FormField, Input } from '../components/ui/FormField';
import { Skeleton } from '../components/ui/Skeleton';
import { useToast } from '../components/ui/Toast';
import { fromDateInputValue, toDateInputValue } from '../lib/format';
import { usePageTitle } from '../lib/usePageTitle';
import { usePermissions } from '../lib/usePermissions';

interface FormState {
  nickname: string;
  addressLine1: string;
  city: string;
  state: string;
  zip: string;
  purchaseDate: string;
  purchasePrice: string;
}

function toForm(p: HomeProfile | null): FormState {
  return {
    nickname: p?.nickname ?? '',
    addressLine1: p?.addressLine1 ?? '',
    city: p?.city ?? '',
    state: p?.state ?? '',
    zip: p?.zip ?? '',
    purchaseDate: toDateInputValue(p?.purchaseDate),
    purchasePrice: p?.purchasePriceCents != null ? String(p.purchasePriceCents / 100) : '',
  };
}

const REQUIRED: Array<keyof FormState> = ['addressLine1', 'city', 'state', 'zip'];

export function HomeProfilePage() {
  usePageTitle('My home');
  const profile = useHomeProfile();
  const save = useSaveHomeProfile();
  const { toast } = useToast();
  const { can } = usePermissions();
  const [form, setForm] = useState<FormState>(() => toForm(null));
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});

  const loaded = profile.data?.profile;
  useEffect(() => {
    if (profile.data) setForm(toForm(profile.data.profile));
  }, [profile.data]);

  const set = (key: keyof FormState) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  function submit(e: FormEvent) {
    e.preventDefault();
    const next: Partial<Record<keyof FormState, string>> = {};
    for (const key of REQUIRED) if (!form[key].trim()) next[key] = 'Required';
    const price = form.purchasePrice.trim();
    if (price !== '' && !(Number(price) >= 0)) next.purchasePrice = 'Enter a dollar amount';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const input: HomeProfileInput = {
      addressLine1: form.addressLine1.trim(),
      city: form.city.trim(),
      state: form.state.trim(),
      zip: form.zip.trim(),
      ...(form.nickname.trim() ? { nickname: form.nickname.trim() } : {}),
      ...(form.purchaseDate ? { purchaseDate: fromDateInputValue(form.purchaseDate) } : {}),
      ...(price !== '' ? { purchasePriceCents: Math.round(Number(price) * 100) } : {}),
    };
    save.mutate(input, {
      onSuccess: () => toast(loaded ? 'Home details saved.' : 'Your home is set up.', 'positive'),
      onError: (err) => toast(err.message, 'danger'),
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="My home"
        description="The house you live in. Its purchase price is where your cost basis starts."
        breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'My home' }]}
      />
      <Card className="max-w-2xl">
        {profile.isPending ? (
          <Skeleton className="h-64" />
        ) : profile.isError ? (
          <ErrorNotice error={profile.error} onRetry={() => void profile.refetch()} />
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
            <FormField label="Nickname" htmlFor="home-nickname" hint="Optional, e.g. “Birch Lane”">
              <Input value={form.nickname} onChange={set('nickname')} maxLength={80} />
            </FormField>
            <FormField
              label="Street address"
              htmlFor="home-address"
              required
              error={errors.addressLine1}
            >
              <Input
                value={form.addressLine1}
                onChange={set('addressLine1')}
                autoComplete="street-address"
              />
            </FormField>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <FormField label="City" htmlFor="home-city" required error={errors.city}>
                <Input value={form.city} onChange={set('city')} autoComplete="address-level2" />
              </FormField>
              <FormField label="State" htmlFor="home-state" required error={errors.state}>
                <Input value={form.state} onChange={set('state')} autoComplete="address-level1" />
              </FormField>
              <FormField label="ZIP" htmlFor="home-zip" required error={errors.zip}>
                <Input
                  value={form.zip}
                  onChange={set('zip')}
                  autoComplete="postal-code"
                  inputMode="numeric"
                />
              </FormField>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField label="Purchase date" htmlFor="home-purchase-date">
                <Input type="date" value={form.purchaseDate} onChange={set('purchaseDate')} />
              </FormField>
              <FormField
                label="Purchase price ($)"
                htmlFor="home-purchase-price"
                error={errors.purchasePrice}
              >
                <Input
                  value={form.purchasePrice}
                  onChange={set('purchasePrice')}
                  inputMode="decimal"
                />
              </FormField>
            </div>
            <div>
              <Button type="submit" busy={save.isPending} disabled={!can('properties')}>
                {loaded ? 'Save' : 'Set up my home'}
              </Button>
            </div>
          </form>
        )}
      </Card>
    </div>
  );
}
