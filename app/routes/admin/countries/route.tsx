import { CountryPicker } from '@/components/countries.ts';
import { Button, Field, JsonForm, Panel } from '@/components/ui.tsx';
import { listAdminCountries } from '@/routes/api/countries/functions/index.ts';
import { memberResource } from '@/routes/api/shared/resource.ts';
import { useState } from 'react';
import { type LoaderFunctionArgs, useLoaderData } from 'react-router';

export function loader(args: LoaderFunctionArgs) {
  return memberResource(args, '/api/admin/countries', listAdminCountries);
}

export default function Countries() {
  const countries = useLoaderData<typeof loader>() ?? [];
  const [codes, setCodes] = useState(() =>
    countries.filter((country) => country.enabled).map((country) => country.code),
  );
  const [saved, setSaved] = useState(false);
  function select(next: string[]) {
    setCodes(next);
    setSaved(false);
  }

  return (
    <div className="stack">
      <h1>Countries</h1>
      <Panel>
        <JsonForm
          action="/api/admin/countries"
          method="PUT"
          transform={() => ({ codes })}
          onPending={(pending) => {
            if (pending) setSaved(false);
          }}
          onSuccess={() => setSaved(true)}
        >
          <Field
            label="Enabled countries"
            hint="Only published pathways in these destinations appear on the website. Clear the list to hide all destinations."
          >
            <CountryPicker
              name="countries"
              multiple
              value={codes}
              onChange={select}
              placeholder="No countries enabled"
            />
          </Field>
          <div className="row">
            <Button
              className="button button-outline"
              onClick={() => select(countries.map((country) => country.code))}
            >
              Select all
            </Button>
            <Button className="button button-outline" onClick={() => select([])}>
              Clear all
            </Button>
            <span aria-live="polite">
              {codes.length} of {countries.length} selected
            </span>
          </div>
          <div className="row">
            <Button type="submit">Save countries</Button>
            {saved && <span role="status">Countries saved.</span>}
          </div>
        </JsonForm>
      </Panel>
    </div>
  );
}
