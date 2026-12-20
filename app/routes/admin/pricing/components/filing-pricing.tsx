import { SidePanel } from '@/components/side-panel.tsx';
import {
  Button,
  Checkbox,
  Field,
  Input,
  JsonForm,
  Panel,
  Select,
} from '@/components/ui.tsx';
import type { filingPrices } from '@/routes/api/providers/helpers/filing-pricing.ts';

export function FilingPricing({
  result,
}: {
  result: Awaited<ReturnType<typeof filingPrices>>;
}) {
  const newOffer: Partial<(typeof result.offers)[number]> = {};
  return (
    <>
      <Panel className="flow">
        <h3>Government filing prices</h3>
        <p>Set a default markup for each service. An offer can have its own price.</p>
        {result.defaults
          .filter((rule) => rule.service === 'filing')
          .map((rule) => (
            <SidePanel key={rule.service} title="Government filing">
              <JsonForm
                action="/api/admin/billing/filing"
                transform={(form) => ({
                  action: 'default',
                  service: rule.service,
                  ...Object.fromEntries(form),
                })}
              >
                <Field label="Markup method">
                  <Select
                    name="mode"
                    defaultValue={rule.mode}
                    options={[
                      ['percent', 'Percentage'],
                      ['flat', 'Flat amount'],
                    ]}
                  />
                </Field>
                <Field label="Markup">
                  <Input
                    name="markup"
                    defaultValue={rule.markup}
                    required
                    inputMode="decimal"
                  />
                </Field>
                <Field label="Currency">
                  <Select
                    name="currency"
                    defaultValue={rule.currency}
                    searchable
                    options={Intl.supportedValuesOf('currency').map((c) => [c, c])}
                  />
                </Field>
                <Button type="submit">Save default</Button>
              </JsonForm>
            </SidePanel>
          ))}
      </Panel>
      <Panel className="flow">
        <h3>Route offers</h3>
        {[
          ...result.offers.filter((offer) => offer.service === 'filing'),
          { ...newOffer, service: 'filing' },
        ].map((offer) => (
          <SidePanel
            key={offer.id || offer.service}
            title={
              (offer.id
                ? 'Edit ' +
                  (result.paths.find((path) => path.id === offer.pathway_id)?.title ||
                    offer.pathway_id)
                : 'Add') +
              ' · ' +
              'Government filing'
            }
          >
            <JsonForm
              action="/api/admin/billing/filing"
              transform={(form) => ({
                action: 'offer',
                service: 'filing',
                markup_mode: offer.markup_mode,
                markup: offer.markup ?? undefined,
                ...Object.fromEntries(form),
                enabled: form.get('enabled') === 'on',
              })}
            >
              <Field label="Pathway">
                <Select
                  name="pathway_id"
                  defaultValue={offer.pathway_id || ''}
                  searchable
                  options={result.paths.map((p) => [p.id, p.country + ' · ' + p.title])}
                />
              </Field>
              <Field label="Government route">
                <Select
                  name="route"
                  defaultValue={offer.route || ''}
                  options={[
                    '',
                    'au-600',
                    'fr-schengen',
                    'de-schengen',
                    'nl-schengen',
                    'uk-visitor',
                    'ca-visitor',
                  ].map((v) => [v, v || 'No filing route'])}
                />
              </Field>
              <Field label="Currency">
                <Select
                  name="currency"
                  defaultValue={offer.currency || 'USD'}
                  searchable
                  options={Intl.supportedValuesOf('currency').map((c) => [c, c])}
                />
              </Field>
              <Field label="Supplier service fee">
                <Input
                  name="supplier"
                  defaultValue={offer.supplier || ''}
                  required
                  inputMode="decimal"
                />
              </Field>
              <Field label="Government fee">
                <Input
                  name="government"
                  defaultValue={offer.government || '0'}
                  required
                  inputMode="decimal"
                />
              </Field>
              <Field label="Cost verification reference">
                <Input
                  name="cost_reference"
                  defaultValue={offer.cost_reference || ''}
                  maxLength={250}
                />
              </Field>
              <Field label="Costs valid through">
                <Input
                  name="expires"
                  type="date"
                  defaultValue={offer.expires?.slice(0, 10) || ''}
                  required
                />
              </Field>
              <Checkbox
                name="enabled"
                defaultChecked={Boolean(offer.enabled)}
                label="Enable sales"
              />
              <Button type="submit">Save offer</Button>
            </JsonForm>
          </SidePanel>
        ))}
      </Panel>
    </>
  );
}
