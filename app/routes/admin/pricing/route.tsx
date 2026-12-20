import { cloudflareContext } from '@/lib/context.ts';
import { getUser } from '@/routes/api/auth/helpers/authentication.ts';
import { canOpenPage } from '@shared/staff-pages.ts';
import { DocumentReviewPricing } from './components/document-review-pricing.tsx';
import { FilingPricing } from './components/filing-pricing.tsx';
import { formatCurrency } from '@/lib/format.ts';
import { LoadingRegion } from '@/components/loading-region.tsx';
import { CountryPicker, countryName, countryOptions } from '@/components/countries.ts';
import { FormDialog } from '@/components/form-dialog.tsx';
import {
  Button,
  Field,
  Input,
  JsonForm,
  Modal,
  Panel,
  Select,
} from '@/components/ui.tsx';
import {
  getReviewSales,
  getPricingSettings,
  getFilingPrices,
  getReviewPricing,
  listBillingPrices,
} from '@/routes/api/billing/functions/index.ts';
import { memberResource } from '@/routes/api/shared/resource.ts';
import { useState } from 'react';
import { data, type LoaderFunctionArgs, useFetcher, useLoaderData } from 'react-router';

export async function loader(args: LoaderFunctionArgs) {
  const { env } = args.context.get(cloudflareContext);
  const user = await getUser(args.request, env, args.url);
  if (!user || user.role !== 'admin') return null;
  const billing = canOpenPage(user, 'billing');
  const review = canOpenPage(user, 'review-pricing');
  const filing = canOpenPage(user, 'filing-pricing');
  if (!billing && !review && !filing)
    throw data('You do not have access to pricing.', { status: 403 });
  const [prices, reviews, settings, reviewPricing, filingPricing] = await Promise.all([
    billing
      ? memberResource(args, '/api/admin/billing/prices', listBillingPrices)
      : null,
    billing
      ? memberResource(args, '/api/admin/billing/review-sales', getReviewSales)
      : null,
    billing
      ? memberResource(args, '/api/admin/billing/settings', getPricingSettings)
      : null,
    review
      ? memberResource(args, '/api/admin/billing/review-settings', getReviewPricing)
      : null,
    filing ? memberResource(args, '/api/admin/billing/filing', getFilingPrices) : null,
  ]);
  return { prices, reviews, settings, reviewPricing, filingPricing };
}

type Price = { id: string; country: string; amount: string; currency: string };
type PriceDialog =
  | { kind: 'add' }
  | { kind: 'edit'; price: Price }
  | { kind: 'remove'; price: Price }
  | { kind: 'preview' }
  | null;

export default function Billing() {
  const result = useLoaderData<typeof loader>();
  if (!result) return null;
  return (
    <div className="stack">
      <h1>Pricing</h1>
      {result.settings && (
        <Panel className="flow">
          <h2>Free access</h2>
          <JsonForm action="/api/admin/billing/settings" method="PUT">
            <div className="fields">
              <Field
                label="Free pathway views"
                hint="Counts distinct pathways. Leave blank for unlimited views."
              >
                <Input
                  name="pathwayLimit"
                  type="number"
                  min={0}
                  max={999999}
                  defaultValue={result.settings.access.pathwayLimit ?? ''}
                />
              </Field>
              <Field
                label="Free active preparations"
                hint="Customers need a subscription to start another preparation once their slots are full."
              >
                <Input
                  name="preparationLimit"
                  type="number"
                  min={0}
                  max={999999}
                  required
                  defaultValue={result.settings.access.preparationLimit}
                />
              </Field>
            </div>
            <Button type="submit">Save access limits</Button>
          </JsonForm>
        </Panel>
      )}
      {result.prices && <SubscriptionPricing prices={result.prices} />}
      {result.reviewPricing && (
        <DocumentReviewPricing settings={result.reviewPricing.settings} />
      )}
      {result.filingPricing && <FilingPricing result={result.filingPricing} />}
      {result.reviews && <ReviewSales reviews={result.reviews} />}
    </div>
  );
}

function SubscriptionPricing({ prices }: { prices: Price[] }) {
  const [dialog, setDialog] = useState<PriceDialog>(null);
  const [scope, setScope] = useState('markets');
  const [currency, setCurrency] = useState('USD');
  const [search, setSearch] = useState('');
  const preview = useFetcher<{ price?: Price | null; error?: string }>();
  const names = new Intl.DisplayNames('en', { type: 'currency' });
  const global = prices.find((price) => price.country === '*');
  const overrides = prices.filter((price) => price.country !== '*');
  const filtered = overrides.filter((price) =>
    (countryName(price.country) + ' ' + price.country + ' ' + price.currency)
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  const editing = dialog?.kind === 'edit' ? dialog.price : null;
  const globalForm = editing ? editing.country === '*' : scope === 'global';
  const availableCountries = countryOptions
    .map(([code]) => code)
    .filter((code) => !overrides.some((price) => price.country === code));
  function openEdit(price: Price) {
    setCurrency(price.currency);
    setDialog({ kind: 'edit', price });
  }
  function openAdd(target: string) {
    setScope(target);
    setCurrency('USD');
    setDialog({ kind: 'add' });
  }
  function actions(price: Price) {
    return (
      <div className="row">
        <Button className="button button-outline" onClick={() => openEdit(price)}>
          Edit price
        </Button>
        <Button
          className="text-action"
          onClick={() => setDialog({ kind: 'remove', price })}
        >
          {price.country === '*' ? 'Unpublish' : 'Remove override'}
        </Button>
      </div>
    );
  }
  return (
    <div className="stack">
      <div className="row between">
        <h2>Subscription pricing</h2>
        <Button
          className="button button-outline"
          onClick={() => setDialog({ kind: 'preview' })}
        >
          Preview a country
        </Button>
      </div>
      <p className="muted">
        Visitors see their country price when one is published. Otherwise, they see the
        global default. Changes apply to new checkouts. Existing subscriptions keep
        their agreed price.
      </p>
      <LoadingRegion
        label="Updating monthly prices"
        sources={[{ path: '/api/admin/billing/prices' }]}
        variant="rows"
      >
        <Panel className="flow">
          <div className="row between">
            <div>
              <h3>Global default</h3>
              <p className="muted">Used in every country without an override.</p>
            </div>
            {global ? (
              <div className="flow">
                <strong>
                  {formatCurrency(global.amount, global.currency)} / month
                </strong>
                {actions(global)}
              </div>
            ) : (
              <div className="flow">
                <p>
                  No global price is published. Visitors without a country price have no
                  subscription offer.
                </p>
                <Button onClick={() => openAdd('global')}>Set global price</Button>
              </div>
            )}
          </div>
        </Panel>
        <Panel className="flow">
          <div className="row between">
            <h3>Country prices ({overrides.length})</h3>
            <Button onClick={() => openAdd('markets')}>Add country prices</Button>
          </div>
          <Field label="Find a country or currency">
            <Input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search country or currency"
            />
          </Field>
          {filtered.length ? (
            <ul className="files">
              {filtered.map((price) => (
                <li key={price.country} className="row between">
                  <div>
                    <strong>{countryName(price.country)}</strong>
                    <p>{formatCurrency(price.amount, price.currency)} / month</p>
                    <small className="muted">{price.currency}</small>
                  </div>
                  {actions(price)}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">
              {overrides.length
                ? 'No matching country prices.'
                : 'No country overrides. Add a country price to offer local pricing.'}
            </p>
          )}
        </Panel>
      </LoadingRegion>
      {(dialog?.kind === 'add' || dialog?.kind === 'edit') && (
        <FormDialog
          title={
            editing
              ? 'Edit ' +
                (editing.country === '*'
                  ? 'global price'
                  : countryName(editing.country) + ' price')
              : 'Set monthly price'
          }
          onClose={() => setDialog(null)}
          submitLabel={editing ? 'Save price' : 'Publish price'}
          action="/api/admin/billing/prices"
          transform={(form) => ({
            countries:
              editing?.country ??
              (scope === 'global' ? '*' : form.getAll('countries').join(',')),
            expectedPriceId: editing?.id,
            currency,
            amount: form.get('amount'),
          })}
        >
          {!editing && (
            <Field label="Applies to">
              <Select
                name="scope"
                options={
                  global
                    ? [['markets', 'Selected countries']]
                    : [
                        ['markets', 'Selected countries'],
                        ['global', 'Global default'],
                      ]
                }
                value={scope}
                onChange={(value) => {
                  setScope(value);
                  if (value === 'global') setCurrency('USD');
                }}
              />
            </Field>
          )}
          {!editing && scope === 'markets' && (
            <Field label="Countries">
              <CountryPicker
                name="countries"
                codes={availableCountries}
                multiple
                placeholder="Choose countries"
              />
            </Field>
          )}
          <Field label="Currency">
            <Select
              name="currency"
              value={currency}
              onChange={setCurrency}
              options={(globalForm ? ['USD'] : Intl.supportedValuesOf('currency')).map(
                (code) => [code, code + ' · ' + names.of(code)],
              )}
            />
          </Field>
          <Field label="Monthly amount">
            <Input
              name="amount"
              defaultValue={editing?.amount ?? ''}
              required
              inputMode="decimal"
              placeholder="1200.00"
            />
          </Field>
        </FormDialog>
      )}
      {dialog?.kind === 'remove' && (
        <FormDialog
          title={
            dialog.price.country === '*'
              ? 'Unpublish global price?'
              : 'Remove ' + countryName(dialog.price.country) + ' override?'
          }
          onClose={() => setDialog(null)}
          submitLabel={
            dialog.price.country === '*' ? 'Unpublish global price' : 'Remove override'
          }
          action="/api/admin/billing/prices"
          method="DELETE"
          danger
          transform={() => ({
            country: dialog.price.country,
            priceId: dialog.price.id,
          })}
        >
          <p>
            {dialog.price.country === '*'
              ? 'Visitors without a country override will no longer see a subscription offer.'
              : global
                ? 'Visitors in ' +
                  countryName(dialog.price.country) +
                  ' will see the global price of ' +
                  formatCurrency(global.amount, global.currency) +
                  ' per month.'
                : 'Visitors in ' +
                  countryName(dialog.price.country) +
                  ' will no longer see a subscription offer because no global price is published.'}
          </p>
        </FormDialog>
      )}
      {dialog?.kind === 'preview' && (
        <Modal title="Preview a country price" onClose={() => setDialog(null)}>
          <preview.Form
            method="get"
            action="/api/admin/billing/preview"
            className="flow"
          >
            <Field label="Visitor location">
              <CountryPicker
                name="country"
                defaultValue={overrides[0]?.country ?? 'NG'}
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
                {preview.data?.price ? (
                  <div className="flow">
                    <strong>
                      {formatCurrency(
                        preview.data.price.amount,
                        preview.data.price.currency,
                      )}{' '}
                      / month
                    </strong>
                    <p className="muted">
                      {preview.data.price.country === '*'
                        ? 'Uses the global default.'
                        : 'Uses the country override for ' +
                          countryName(preview.data.price.country) +
                          '.'}
                    </p>
                  </div>
                ) : preview.data ? (
                  <p>
                    {preview.data.error ||
                      'No country price or global default is published for this location.'}
                  </p>
                ) : null}
              </output>
            </LoadingRegion>
            <Button
              type="submit"
              disabled={preview.state !== 'idle'}
              aria-busy={preview.state !== 'idle'}
            >
              Check price
            </Button>
          </preview.Form>
        </Modal>
      )}
    </div>
  );
}

function ReviewSales({
  reviews,
}: {
  reviews: NonNullable<NonNullable<Awaited<ReturnType<typeof loader>>>['reviews']>;
}) {
  return (
    <Panel className="flow">
      <h2>Document check sales</h2>
      <p className="muted">
        {reviews.mode === 'sandbox' ? 'Sandbox orders only' : 'Live orders only'} · All
        completed paid checks before fees and expenses.
      </p>
      {!reviews.sales.length && <p>No completed paid checks yet.</p>}
      {reviews.sales.map((row) => (
        <div key={row.currency}>
          <h3>
            {formatCurrency(row.gross, row.currency)} {row.currency}
          </h3>
          <dl className="visa-facts">
            <div>
              <dt>Paying customers</dt>
              <dd>{row.buyers}</dd>
            </div>
            <div>
              <dt>Completed checks</dt>
              <dd>{row.checks}</dd>
            </div>
            <div>
              <dt>Checks at the repeat price</dt>
              <dd>{row.repeats}</dd>
            </div>
          </dl>
        </div>
      ))}
    </Panel>
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';
