import { LoadingRegion } from '@/components/loading-region.tsx';
import { providerDefinitions } from '@shared/visa-providers.ts';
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
import { catalogueHistoryPath } from '@/routes/admin/catalogue-runs/history.tsx';
import { Records } from '@/routes/admin/components/tables.tsx';
import { getProviderSettings } from '@/routes/api/providers/functions/index.ts';
import { memberResource } from '@/routes/api/shared/resource.ts';
import {
  Link,
  type LoaderFunctionArgs,
  useLoaderData,
  useNavigate,
} from 'react-router';

export async function loader(args: LoaderFunctionArgs) {
  return memberResource(args, '/api/admin/providers', getProviderSettings);
}

const names = Object.fromEntries(
  Object.entries(providerDefinitions).map(([id, definition]) => [id, definition.name]),
);

export default function Providers() {
  const result = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  if (!result) return null;
  const newOffer: Partial<(typeof result.offers)[number]> = {};
  return (
    <div className="stack">
      <h2>Visa providers</h2>
      {!result.checkoutReady && (
        <Panel>
          <p>Paid services are awaiting checkout configuration.</p>
        </Panel>
      )}
      {result.providers.map((provider) => (
        <Panel key={provider.id} className="flow">
          <h2>{names[provider.id]}</h2>
          <p>{providerDefinitions[provider.id]?.description}</p>
          <LoadingRegion
            label={'Updating ' + names[provider.id]}
            variant="lines"
            count={2}
            sources={[
              {
                path: '/api/admin/providers',
                operation: 'provider',
                values: { id: provider.id },
              },
              {
                path: '/api/admin/providers',
                operation: 'sync',
                values: { id: provider.id },
              },
            ]}
          >
            <p>{provider.enabled ? 'Active' : 'Off'}</p>
            <p>Purposes: {provider.purposes.join(', ') || 'None selected'}</p>
            {provider.id !== 'opaige' && (
              <p>
                {provider.last_error ||
                  (provider.run_id
                    ? 'Import in progress'
                    : provider.checked_at
                      ? 'Last import ' + provider.checked_at.slice(0, 10)
                      : 'No completed import yet')}
              </p>
            )}
            {provider.id !== 'opaige' && (
              <p>
                {provider.refresh_count} refreshes per {provider.refresh_period}
                {provider.enabled && provider.next_import_at > 0
                  ? ' · Next scheduled refresh ' +
                    new Date(provider.next_import_at).toLocaleString()
                  : ''}
              </p>
            )}
            {provider.id !== 'opaige' && (
              <p>Checklist agent · {provider.checklist_model || 'Off'}</p>
            )}
            {provider.last_error && <p role="alert">{provider.last_error}</p>}
          </LoadingRegion>
          <SidePanel title={'Manage ' + names[provider.id]}>
            <JsonForm
              action="/api/admin/providers"
              transform={(form) => ({
                action: 'provider',
                id: provider.id,
                enabled: form.get('enabled') === 'on',
                purposes: form.getAll('purposes'),
                ttl_days: Number(form.get('ttl_days')),
                refresh_count:
                  provider.id === 'opaige'
                    ? provider.refresh_count
                    : Number(form.get('refresh_count')),
                checklist_model:
                  provider.id === 'opaige' ? undefined : form.get('checklist_model'),
                refresh_period:
                  provider.id === 'opaige'
                    ? provider.refresh_period
                    : form.get('refresh_period'),
              })}
            >
              <Checkbox
                name="enabled"
                defaultChecked={Boolean(provider.enabled)}
                label="Enable provider"
              />
              <Field
                label="Enabled purposes"
                hint="Only selected purposes are imported or offered for document checks. Choose at least one to activate the provider."
              >
                <Select
                  name="purposes"
                  multiple
                  defaultValue={provider.purposes}
                  options={(providerDefinitions[provider.id]?.purposes ?? []).map(
                    (purpose) => [purpose, purpose],
                  )}
                />
              </Field>
              {provider.id === 'nomadterminal' && (
                <a
                  href="https://nomadterminal.com/visas/"
                  target="_blank"
                  rel="noreferrer"
                >
                  Data: Digital Nomad Visa Tracker by Nomad Terminal, CC BY 4.0
                </a>
              )}
              <Field label="Data lifetime in days">
                <Input
                  name="ttl_days"
                  type="number"
                  min={1}
                  max={365}
                  defaultValue={provider.ttl_days}
                  required
                />
              </Field>
              {provider.id !== 'opaige' && (
                <>
                  <Field
                    label="Checklist agent model"
                    hint="Enter an OpenRouter model ID to extract supported documents during refreshes. Leave blank to turn extraction off. Choose a model that supports web search to read official route guidance."
                  >
                    <Input
                      name="checklist_model"
                      defaultValue={provider.checklist_model ?? ''}
                      placeholder="provider/model"
                      maxLength={180}
                    />
                  </Field>
                  {!result.checklistAgentReady && (
                    <p className="notice">
                      Set OPENROUTER_API_KEY on the server to use the checklist agent.
                    </p>
                  )}
                  <Field label="Catalogue refreshes per period">
                    <Input
                      name="refresh_count"
                      type="number"
                      min={1}
                      max={288}
                      step={1}
                      defaultValue={provider.refresh_count}
                      required
                    />
                  </Field>
                  <Field label="Refresh period">
                    <Select
                      name="refresh_period"
                      defaultValue={provider.refresh_period}
                      options={[
                        ['day', 'Day'],
                        ['week', 'Week'],
                      ]}
                    />
                  </Field>
                  <p>
                    Refreshes are spaced evenly, for example 4 per day or 3 per week.
                    Due imports start within five minutes. A refresh can make several
                    API requests while it imports the catalogue. Set the data lifetime
                    long enough to cover the time between refreshes.
                  </p>
                </>
              )}
              <Button type="submit">Save provider</Button>
            </JsonForm>
          </SidePanel>
          {provider.id !== 'opaige' && (
            <JsonForm<{ error?: string; link?: string; runId?: string }>
              action="/api/admin/providers"
              transform={() => ({ action: 'sync', id: provider.id })}
              onSuccess={({ runId }) => {
                void navigate(
                  runId
                    ? catalogueHistoryPath + '/' + runId
                    : catalogueHistoryPath + '?provider=' + provider.id,
                );
              }}
            >
              <div className="row">
                <Button type="submit" disabled={!provider.enabled}>
                  Refresh catalogue
                </Button>
                <Link
                  className="button button-outline"
                  to={catalogueHistoryPath + '?provider=' + provider.id}
                >
                  View refresh history
                </Link>
              </div>
            </JsonForm>
          )}
        </Panel>
      ))}
      <Panel className="flow">
        <h3>Opaige pricing</h3>
        <p>Set a default markup for each service. An offer can have its own price.</p>
        {result.defaults.map((rule) => (
          <SidePanel
            key={rule.service}
            title={rule.service === 'review' ? 'File review' : 'Government filing'}
          >
            <JsonForm
              action="/api/admin/providers"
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
          ...result.offers,
          { ...newOffer, service: 'review' },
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
              (offer.service === 'filing' ? 'Government filing' : 'File review')
            }
          >
            <JsonForm
              action="/api/admin/providers"
              transform={(form) => ({
                action: 'offer',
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
              <Field label="Service">
                <Select
                  name="service"
                  defaultValue={offer.service || 'review'}
                  options={[
                    ['review', 'File review'],
                    ['filing', 'Government filing'],
                  ]}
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
      {result.sources.length > 0 && (
        <SidePanel title="Review imported records">
          <JsonForm
            action="/api/admin/providers"
            transform={(form) => {
              const [provider, externalId] = JSON.parse(String(form.get('record'))) as [
                string,
                string,
              ];
              return {
                action: 'alias',
                provider,
                external_id: externalId,
                pathway_id: form.get('pathway_id'),
              };
            }}
          >
            <Field label="Provider record">
              <Select
                name="record"
                searchable
                defaultValue={JSON.stringify([
                  result.sources[0].provider,
                  result.sources[0].external_id,
                ])}
                options={result.sources.map((source) => [
                  JSON.stringify([source.provider, source.external_id]),
                  (source.needs_mapping ? 'Needs mapping · ' : '') +
                    names[source.provider] +
                    ' · ' +
                    source.title +
                    ' · ' +
                    source.external_id +
                    ' · Valid until ' +
                    source.expires.slice(0, 10),
                ])}
              />
            </Field>
            <Field label="Pathway">
              <Select
                name="pathway_id"
                searchable
                options={result.paths.map((pathway) => [
                  pathway.id,
                  pathway.country + ' · ' + pathway.title,
                ])}
              />
            </Field>
            <Button type="submit">Link to pathway</Button>
          </JsonForm>
        </SidePanel>
      )}
      {result.attention.length > 0 && (
        <Panel className="flow">
          <h3>Orders needing attention</h3>
          {result.attention.map((order) => (
            <section key={order.id}>
              <p>
                {order.service}: {order.state}
              </p>
              <p>{order.reason}</p>
              <JsonForm
                action="/api/admin/providers"
                transform={() => ({ action: 'recheck', id: order.id })}
              >
                <Button type="submit">Retry reconciliation</Button>
              </JsonForm>
            </section>
          ))}
        </Panel>
      )}
      {result.refunds.length > 0 && (
        <Panel className="flow">
          <h3>Refunds</h3>
          <Records records={result.refunds} />
        </Panel>
      )}
    </div>
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';
