import { LoadingRegion } from '@/components/loading-region.tsx';
import { CountryPicker, countryName } from '@/components/countries.ts';
import { Icon } from '@/components/icon.tsx';
import {
  Button,
  Checkbox,
  Field,
  Input,
  JsonForm,
  Panel,
  Select,
} from '@/components/ui.tsx';
import { useSession } from '@/lib/session.ts';
import { listAdminPathways } from '@/routes/api/pathways/functions/index.ts';
import { memberResource } from '@/routes/api/shared/resource.ts';
import { factGroups } from '@shared/pathway-facts.ts';
import { pathwayBulkLimit } from '@shared/publication.ts';
import type { DirectoryAdminRow } from '@shared/types.ts';
import { useEffect, useRef, useState } from 'react';
import {
  type LoaderFunctionArgs,
  Link,
  useLoaderData,
  useSearchParams,
} from 'react-router';

export async function loader(args: LoaderFunctionArgs) {
  return memberResource(args, '/api/admin/pathways?view=list', listAdminPathways);
}

const groupOptions: [string, string][] = [
  ['country', 'Country'],
  ['category', 'Pathway purpose'],
  ['status', 'Publication status'],
  ['none', 'No grouping'],
  ...factGroups.flatMap(([, fields]) =>
    fields
      .filter(([, , type]) => Array.isArray(type))
      .map(([key, label]): [string, string] => [key, label]),
  ),
];
const publication = (pathway: DirectoryAdminRow) =>
  pathway.archived
    ? 'Archived'
    : (pathway.directoryVisible ?? pathway.published)
      ? 'Published'
      : 'Pending';

type BulkResult = {
  error?: string;
  published?: number;
  archived?: number;
  restored?: number;
};

export default function Pathways() {
  const pathways = useLoaderData<typeof loader>() ?? [];
  const session = useSession();
  const [params] = useSearchParams();
  const statuses = ['Published', 'Pending', 'Archived'];
  const active =
    statuses.find((status) => status.toLowerCase() === params.get('status')) ??
    'Published';
  const [countries, setCountries] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [grouping, setGrouping] = useState('country');
  const [selected, setSelected] = useState<string[]>([]);
  const [pendingAction, setPendingAction] = useState('publish');
  const [savingSelection, setSavingSelection] = useState(false);
  const [bulkMessage, setBulkMessage] = useState('');
  const submittedCount = useRef(0);
  useEffect(() => {
    setSelected([]);
    setBulkMessage('');
  }, [active, countries, query]);
  useEffect(() => {
    try {
      const saved = localStorage.getItem('vc-pathway-group:' + session.user?.id);
      if (saved && groupOptions.some(([key]) => key === saved)) setGrouping(saved);
    } catch {}
  }, [session.user?.id]);
  const chooseGrouping = (value: string) => {
    setGrouping(value);
    try {
      localStorage.setItem('vc-pathway-group:' + session.user?.id, value);
    } catch {}
  };
  const filtered = pathways
    .filter(
      (pathway) =>
        publication(pathway) === active &&
        (!countries.length || countries.includes(pathway.country_code)) &&
        pathway.title.toLowerCase().includes(query.trim().toLowerCase()),
    )
    .sort((a, b) => a.title.localeCompare(b.title));
  const selectedIds = new Set(
    filtered
      .filter((pathway) => selected.includes(pathway.id))
      .map((pathway) => pathway.id),
  );
  const matchingIds = filtered.slice(0, pathwayBulkLimit).map((pathway) => pathway.id);
  const allMatchingSelected = matchingIds.every((id) => selectedIds.has(id));
  const bulkAction =
    active === 'Pending'
      ? pendingAction
      : active === 'Published'
        ? 'archive'
        : 'restore';
  const groups = new Map<string, DirectoryAdminRow[]>();
  for (const pathway of filtered) {
    const name =
      grouping === 'country'
        ? pathway.country
        : grouping === 'category'
          ? pathway.category
          : grouping === 'status'
            ? publication(pathway)
            : grouping === 'none'
              ? ''
              : String(pathway.facts?.[grouping] || 'Unspecified');
    groups.set(name, [...(groups.get(name) ?? []), pathway]);
  }
  const rows = (items: DirectoryAdminRow[]) => (
    <ul className="files">
      {items.map((pathway) => (
        <li key={pathway.id} className="row between">
          <div>
            <Checkbox
              label={<strong>{pathway.title}</strong>}
              checked={selectedIds.has(pathway.id)}
              disabled={
                savingSelection ||
                (selectedIds.size >= pathwayBulkLimit && !selectedIds.has(pathway.id))
              }
              onChange={(event) => {
                const checked = event.target.checked;
                setSelected((ids) =>
                  checked
                    ? [...ids, pathway.id]
                    : ids.filter((id) => id !== pathway.id),
                );
              }}
            />
            <p className="muted">
              {[
                grouping !== 'country' && countryName(pathway.country_code),
                grouping !== 'category' && pathway.category,
                grouping !== 'status' && publication(pathway),
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {active === 'Pending' && <p>{pathway.pendingReason}</p>}
            {pathway.publicationCheckedAt && (
              <p className="muted">
                Last checked{' '}
                {new Date(pathway.publicationCheckedAt)
                  .toISOString()
                  .slice(0, 16)
                  .replace('T', ' ')}{' '}
                UTC
              </p>
            )}
            {pathway.publicationEvidence?.length ? (
              <details>
                <summary>Verification evidence</summary>
                {pathway.publicationEvidence.map((quote, index) => (
                  <p key={index}>{quote}</p>
                ))}
              </details>
            ) : null}
          </div>
          <div className="row">
            {active === 'Pending' &&
              pathway.publicationSource?.startsWith('https://') && (
                <a
                  className="source"
                  href={pathway.publicationSource}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open source
                </a>
              )}
            {active === 'Pending' && pathway.canRetryPublication && (
              <JsonForm
                action={'/api/admin/pathways/' + pathway.id + '/retry-publication'}
              >
                <Button className="button button-outline" type="submit">
                  Retry verification
                </Button>
              </JsonForm>
            )}
            {pathway.archived ? (
              <JsonForm action={'/api/admin/pathways/' + pathway.id + '/restore'}>
                <Button type="submit" className="button button-outline">
                  Restore as draft
                </Button>
              </JsonForm>
            ) : (
              <Link
                className="button button-outline"
                to={'/admin/pathways/' + pathway.id + '/edit'}
              >
                {active === 'Pending' ? 'Review pathway' : 'Edit'}
              </Link>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
  return (
    <Panel className="flow">
      <div className="row between">
        <h3>Pathway directory</h3>
        <div className="row">
          <Link className="button button-outline" to="/admin/countries">
            Countries
          </Link>
          <Link className="button" to="/admin/pathways/new">
            New pathway
          </Link>
        </div>
      </div>
      <nav className="admin-tabs" aria-label="Pathway publication status">
        {statuses.map((status) => (
          <Link
            key={status}
            to={'?status=' + status.toLowerCase()}
            preventScrollReset
            aria-current={active === status ? 'page' : undefined}
          >
            {status} (
            {pathways.filter((pathway) => publication(pathway) === status).length})
          </Link>
        ))}
      </nav>
      <div className="fields directory-tools">
        <Field label="Countries">
          <CountryPicker
            name="directory-country"
            codes={[...new Set(pathways.map((pathway) => pathway.country_code))]}
            multiple
            value={countries}
            onChange={setCountries}
            placeholder="All countries"
          />
        </Field>
        <Field label="Pathway">
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by title"
          />
        </Field>
        <Field label="Group by">
          <Select
            name="directory-group"
            options={groupOptions}
            value={grouping}
            onChange={chooseGrouping}
          />
        </Field>
      </div>
      {(filtered.length > 0 || savingSelection) && (
        <JsonForm<BulkResult>
          action={'/api/admin/pathways/' + bulkAction}
          transform={() => {
            submittedCount.current = selectedIds.size;
            setBulkMessage('');
            return { ids: [...selectedIds] };
          }}
          onPending={setSavingSelection}
          onSuccess={(result) => {
            const count = result.published ?? result.archived ?? result.restored ?? 0;
            const action =
              result.published !== undefined
                ? 'published'
                : result.archived !== undefined
                  ? 'archived'
                  : 'restored as drafts';
            const skipped = submittedCount.current - count;
            setBulkMessage(
              `${count} ${count === 1 ? 'pathway' : 'pathways'} ${action}.` +
                (skipped > 0 ? ` ${skipped} unchanged.` : ''),
            );
            setSelected([]);
          }}
        >
          <div className="row between">
            <div className="row">
              <Checkbox
                label={
                  filtered.length > pathwayBulkLimit
                    ? `Select first ${pathwayBulkLimit} matches`
                    : 'Select all matching pathways'
                }
                checked={allMatchingSelected}
                onChange={(event) =>
                  setSelected(event.target.checked ? matchingIds : [])
                }
              />
              <span className="muted">{selectedIds.size} selected</span>
            </div>
            <div className="row pathway-bulk-actions">
              {active === 'Pending' && (
                <Field label="Bulk action">
                  <Select
                    name="bulk-action"
                    options={[
                      ['publish', 'Publish'],
                      ['archive', 'Archive'],
                    ]}
                    value={pendingAction}
                    onChange={setPendingAction}
                  />
                </Field>
              )}
              <Button type="submit" disabled={!selectedIds.size}>
                {bulkAction === 'publish'
                  ? 'Publish selected'
                  : bulkAction === 'archive'
                    ? 'Archive selected'
                    : 'Restore selected as drafts'}
              </Button>
            </div>
          </div>
        </JsonForm>
      )}
      {bulkMessage && <p role="status">{bulkMessage}</p>}
      <LoadingRegion
        label="Updating pathways"
        sources={[{ path: '/api/admin/pathways' }]}
        variant="rows"
      >
        <div id="admin-results">
          {!filtered.length ? (
            <p>No matching pathways.</p>
          ) : grouping === 'none' ? (
            rows(filtered)
          ) : (
            [...groups]
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([name, items]) => (
                <details
                  key={grouping + ':' + name}
                  open={
                    active === 'Pending' || countries.length > 0 || Boolean(query)
                      ? true
                      : undefined
                  }
                >
                  <summary>
                    <span>
                      {grouping === 'country'
                        ? countryName(items[0].country_code)
                        : name}
                    </span>
                    <small>
                      {items.length} {items.length === 1 ? 'pathway' : 'pathways'}
                    </small>
                    <Icon name="down" />
                  </summary>
                  {rows(items)}
                </details>
              ))
          )}
        </div>
      </LoadingRegion>
    </Panel>
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';
