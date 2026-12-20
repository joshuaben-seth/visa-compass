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
  return (
    <div className="stack">
      <div className="row between">
        <h2>Visa providers</h2>
        <Link className="button button-outline" to={catalogueHistoryPath}>
          Catalogue runs
        </Link>
      </div>
      {!result.checkoutReady && (
        <Panel>
          <p>Government filing is awaiting checkout configuration.</p>
        </Panel>
      )}
      {result.providers.map((provider) => (
        <Panel key={provider.id} className="flow">
          <h2>{names[provider.id]}</h2>
          <div className="row">
            {providerDefinitions[provider.id]?.capabilities.map((label) => (
              <span key={label} className="badge">
                {label}
              </span>
            ))}
          </div>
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
