import { formatCurrency } from '@/lib/format.ts';
import { LoadingRegion } from '@/components/loading-region.tsx';
import { CountryPicker, countryName } from '@/components/countries.ts';
import { FormDialog } from '@/components/form-dialog.tsx';
import { Button, Field, Input, Modal, Panel, Select } from '@/components/ui.tsx';
import { listBillingPrices } from '@/routes/api/billing/functions/index.ts';
import { memberResource } from '@/routes/api/shared/resource.ts';
import { useState } from 'react';
import { type LoaderFunctionArgs, useFetcher, useLoaderData } from 'react-router';

export async function loader(args: LoaderFunctionArgs) {
  return memberResource(args, '/api/admin/billing/prices', listBillingPrices);
}

export default function Billing() {
  const prices = useLoaderData<typeof loader>() ?? [];
  const [dialog, setDialog] = useState<'price' | 'preview' | null>(null);
  const [scope, setScope] = useState('global');
  const preview = useFetcher<{
    price?: { currency: string; amount: string };
    error?: string;
  }>();
  const names = new Intl.DisplayNames('en', { type: 'currency' });
  return (
    <Panel className="flow">
      <div className="row between">
        <h2>Monthly prices</h2>
        <div className="row">
          {prices.length > 0 && (
            <Button
              className="button button-outline"
              onClick={() => setDialog('preview')}
            >
              Preview price
            </Button>
          )}
          <Button onClick={() => setDialog('price')}>Set price</Button>
        </div>
      </div>
      <LoadingRegion
        label="Updating monthly prices"
        sources={[{ path: '/api/admin/billing/prices' }]}
        variant="rows"
      >
        {prices.length ? (
          <ul className="files">
            {prices.map((price) => (
              <li key={price.country} className="row between">
                <strong>
                  {price.country === '*'
                    ? 'Global default'
                    : countryName(price.country)}
                </strong>
                <span>{formatCurrency(price.amount, price.currency)} / month</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No monthly prices published yet.</p>
        )}
      </LoadingRegion>
      {dialog === 'price' && (
        <FormDialog
          title="Set monthly price"
          onClose={() => setDialog(null)}
          submitLabel="Publish price"
          action="/api/admin/billing/prices"
          transform={(form) => ({
            countries: scope === 'global' ? '*' : form.getAll('countries').join(','),
            currency: form.get('currency'),
            amount: form.get('amount'),
          })}
        >
          <Field label="Applies to">
            <Select
              name="scope"
              options={
                prices.length
                  ? [
                      ['global', 'Global default'],
                      ['markets', 'Selected countries'],
                    ]
                  : [['global', 'Global default']]
              }
              value={scope}
              onChange={setScope}
            />
          </Field>
          {scope === 'markets' && (
            <Field label="Countries">
              <CountryPicker name="countries" multiple placeholder="Choose countries" />
            </Field>
          )}
          <Field label="Currency">
            <Select
              name="currency"
              defaultValue="USD"
              options={(scope === 'global'
                ? ['USD']
                : Intl.supportedValuesOf('currency')
              ).map((currency) => [currency, currency + ' · ' + names.of(currency)])}
            />
          </Field>
          <Field label="Monthly amount">
            <Input name="amount" required inputMode="decimal" />
          </Field>
        </FormDialog>
      )}
      {dialog === 'preview' && (
        <Modal title="Preview monthly price" onClose={() => setDialog(null)}>
          <preview.Form
            method="get"
            action="/api/admin/billing/preview"
            className="flow"
          >
            <Field label="Country">
              <CountryPicker
                name="country"
                defaultValue="AF"
                placeholder="Choose a country"
              />
            </Field>
            <LoadingRegion
              label="Loading price preview"
              variant="lines"
              count={1}
              busy={preview.state !== 'idle'}
            >
              <output aria-live="polite">
                {preview.data?.price
                  ? formatCurrency(
                      preview.data.price.amount,
                      preview.data.price.currency,
                    ) + ' per month'
                  : preview.data?.error}
              </output>
            </LoadingRegion>
            <Button
              type="submit"
              disabled={preview.state !== 'idle'}
              aria-busy={preview.state !== 'idle'}
            >
              Preview price
            </Button>
          </preview.Form>
        </Modal>
      )}
    </Panel>
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';
