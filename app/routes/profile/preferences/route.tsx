import {
  Link,
  useActionData,
  useLoaderData,
  useSearchParams,
  type LoaderFunctionArgs,
} from 'react-router';
import {
  Button,
  ErrorMessage,
  Field,
  Panel,
  PendingForm,
  Select,
} from '@/components/ui.tsx';
import { CountryPicker } from '@/components/countries.ts';
import { listPathways } from '@/routes/api/pathways/functions/index.ts';
import { getQuizPreferences } from '@/routes/api/quiz/functions/index.ts';
import { resource } from '@/routes/api/shared/resource.ts';
import { quizSteps } from '@/routes/quiz/options.tsx';
import { useState } from 'react';

export { action } from '@/routes/quiz/route.tsx';

export async function loader(args: LoaderFunctionArgs) {
  const [preferences, pathways] = await Promise.all([
    resource(args, '/api/welcome-quiz', getQuizPreferences),
    resource(args, '/api/pathways', listPathways),
  ]);
  return {
    preferences,
    codes: [...new Set(pathways.map((pathway) => pathway.country_code))],
  };
}

export default function Preferences() {
  const { preferences, codes } = useLoaderData<typeof loader>();
  const [params] = useSearchParams();
  const error = useActionData<{ error?: string }>();
  const [countries, setCountries] = useState(preferences?.countries ?? []);
  const filters = new URLSearchParams();
  if (preferences?.purpose && preferences.purpose !== 'unsure')
    filters.set('purpose', preferences.purpose);
  for (const code of preferences?.countries ?? [])
    if (code !== 'unsure') filters.append('country', code);

  return (
    <div className="stack">
      <Link className="source" to="/profile">
        Profile
      </Link>
      <h1>Pathway preferences</h1>
      <Panel>
        <PendingForm method="post" className="flow">
          <input type="hidden" name="intent" value="preferences" />
          {quizSteps.map(({ key, label, options }) => (
            <Field key={key} label={label}>
              {key === 'countries' ? (
                <CountryPicker
                  name="countries"
                  multiple
                  codes={codes}
                  leadingOptions={[['unsure', 'I’m open to suggestions']]}
                  value={countries}
                  onChange={(next: string[]) => {
                    setCountries(
                      next.includes('unsure') && !countries.includes('unsure')
                        ? ['unsure']
                        : next.filter((code) => code !== 'unsure'),
                    );
                  }}
                  placeholder="All destinations"
                />
              ) : (
                <Select
                  name={key}
                  defaultValue={
                    preferences?.[key as 'purpose' | 'timing' | 'budget'] ?? ''
                  }
                  options={[
                    ['', 'No preference'],
                    ...(options ?? []).map(([value, name]): [string, string] => [
                      value,
                      name,
                    ]),
                  ]}
                />
              )}
            </Field>
          ))}
          <ErrorMessage message={error?.error} />
          <div className="row">
            <Button type="submit">Save preferences</Button>
            {preferences && (
              <Link className="source" to={'/' + (filters.size ? '?' + filters : '')}>
                Explore matching pathways
              </Link>
            )}
          </div>
          {params.has('saved') && !error && <p role="status">Preferences saved.</p>}
        </PendingForm>
      </Panel>
    </div>
  );
}
