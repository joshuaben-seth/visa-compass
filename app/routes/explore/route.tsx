import { purposes } from '@shared/visa-providers.ts';
import { CountryPicker } from '@/components/countries.ts';
import { Icon } from '@/components/icon.tsx';
import { PathwayCardView } from '@/components/pathway-card.tsx';
import { Button, Empty, Field, Input, Modal, Select } from '@/components/ui.tsx';
import { listPathways } from '@/routes/api/pathways/functions/index.ts';
import { resource } from '@/routes/api/shared/resource.ts';
import { Quiz } from '@/routes/quiz/route.tsx';
import { type PathwayCard } from '@shared/types.ts';
import { useState } from 'react';
import {
  type LoaderFunctionArgs,
  Link,
  useLoaderData,
  useSearchParams,
} from 'react-router';

export async function loader(args: LoaderFunctionArgs) {
  return {
    pathways: (await resource(args, '/api/pathways', listPathways)) as PathwayCard[],
    welcome: !args.request.headers.get('Cookie')?.includes('vc-welcome-quiz=1'),
  };
}

export function shouldRevalidate({
  currentUrl,
  nextUrl,
  defaultShouldRevalidate,
}: import('react-router').ShouldRevalidateFunctionArgs) {
  return currentUrl.pathname === nextUrl.pathname &&
    currentUrl.search !== nextUrl.search
    ? false
    : defaultShouldRevalidate;
}

export default function Directory() {
  const { pathways, welcome } = useLoaderData<typeof loader>();
  const [params, setParams] = useSearchParams();
  const [searchOpen, setSearchOpen] = useState(Boolean(params.get('q')));
  const [filtersOpen, setFiltersOpen] = useState(false);
  if (welcome) return <Quiz pathways={pathways} />;
  const countries = params.getAll('country');
  const purpose = params.get('purpose') || '';
  const passport = params.get('passport') || '';
  const query = params.get('q') || '';
  const change = (key: string, value: string | string[]) => {
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete(key);
        for (const part of Array.isArray(value) ? value : [value])
          if (part) next.append(key, part);
        return next;
      },
      { replace: true },
    );
  };
  const filtered = pathways.filter(
    (p) =>
      (!countries.length || countries.includes(p.country_code)) &&
      (!purpose || p.category === purpose) &&
      (!passport || p.passport_countries?.includes(passport)) &&
      (!query ||
        [p.title, p.country, p.summary]
          .join(' ')
          .toLocaleLowerCase()
          .includes(query.toLocaleLowerCase())),
  );
  const purposeOptions = [
    '',
    ...purposes.filter(
      (value) => pathways.some((p) => p.category === value) || purpose === value,
    ),
  ].map((value): [string, string] => [value, value || 'All purposes']);
  const filters = (
    <div className="directory-filters">
      <Field label="Listed passport country">
        <CountryPicker
          name="passport"
          value={passport}
          leadingOptions={[['', 'All passports']]}
          onChange={(v: string) => change('passport', v)}
          placeholder="All passports"
        />
      </Field>
      <Field label="Destination">
        <CountryPicker
          name="country"
          codes={[...new Set(pathways.map((p) => p.country_code))]}
          multiple
          value={countries}
          onChange={(v: string[]) => change('country', v)}
          placeholder="All countries"
        />
      </Field>
      <Field label="Purpose" className="directory-purpose-field">
        <Select
          name="purpose"
          value={purpose}
          onChange={(v: string) => change('purpose', v)}
          options={purposeOptions}
        />
      </Field>
    </div>
  );
  return (
    <section id="directory" aria-labelledby="directory-title">
      <div className="directory-toolbar">
        <header className="directory-header">
          <h1 id="directory-title" tabIndex={-1}>
            Pathways
          </h1>
          <div className="directory-actions row">
            <div className="directory-purpose">
              <span className="sk-label">Pathway purpose</span>
              <Select
                name="mobile-purpose"
                value={purpose}
                onChange={(v: string) => change('purpose', v)}
                options={purposeOptions}
              />
            </div>
            <Button
              className="icon-button"
              data-action="directory-filters"
              aria-label="Filters"
              aria-haspopup="dialog"
              onClick={() => setFiltersOpen(true)}
            >
              <Icon name="filters" />
            </Button>
            <Link className="text-action" data-action="quiz" to="/quiz">
              Quick quiz
            </Link>
            <Button
              className="icon-button"
              aria-label="Search pathways"
              aria-controls="directory-search"
              aria-expanded={searchOpen}
              onClick={() => setSearchOpen(!searchOpen)}
            >
              <Icon name="search" />
            </Button>
          </div>
        </header>
        <div id="directory-search" hidden={!searchOpen}>
          <label className="search">
            <Icon name="search" />
            <Input
              type="search"
              aria-label="Search pathways"
              value={query}
              onChange={(e) => change('q', e.target.value)}
            />
          </label>
        </div>
      </div>
      <div className="directory-filter-slot">{filters}</div>
      <div className="filter-status">
        <p className="count" aria-live="polite">
          {filtered.length} {filtered.length === 1 ? 'pathway' : 'pathways'}
        </p>
        <div className="row">
          <Button
            id="clear-filters"
            hidden={!params.size}
            onClick={() => setParams({}, { replace: true })}
          >
            Clear filters
          </Button>
        </div>
      </div>
      <div className="entries" id="results">
        {filtered.map((p) => (
          <PathwayCardView key={p.id} pathway={p} />
        ))}
      </div>
      {!filtered.length && <Empty>No pathways match these filters.</Empty>}
      {filtersOpen && (
        <Modal
          title="Filters"
          onClose={() => setFiltersOpen(false)}
          actions={
            <Button data-filter-results onClick={() => setFiltersOpen(false)}>
              Show {filtered.length} {filtered.length === 1 ? 'pathway' : 'pathways'}
            </Button>
          }
        >
          {filters}
          <Link
            className="text-action"
            to="/quiz"
            onClick={() => setFiltersOpen(false)}
          >
            Quick quiz
          </Link>
        </Modal>
      )}
    </section>
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';
export const handle = { screen: 'explore', private: false };
