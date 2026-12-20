import { formatCurrency } from '@/lib/format.ts';
import { LoadingRegion } from '@/components/loading-region.tsx';
import { CountryPicker } from '@/components/countries.ts';
import { SidePanel } from '@/components/side-panel.tsx';
import {
  Button,
  Field,
  Input,
  JsonForm,
  Panel,
  Select,
  SignInRequired,
} from '@/components/ui.tsx';
import { getProfileMatches } from '@/routes/api/profile/functions/index.ts';
import { memberResource } from '@/routes/api/shared/resource.ts';
import { type LoaderFunctionArgs, Link, useLoaderData } from 'react-router';

export async function loader(args: LoaderFunctionArgs) {
  return memberResource(args, '/api/profile/matches', getProfileMatches);
}

export default function Matches() {
  return <MatchesPanel result={useLoaderData<typeof loader>()} />;
}

export function MatchesPanel({
  result,
}: {
  result: Awaited<ReturnType<typeof loader>>;
}) {
  if (!result) return <SignInRequired />;
  const { answers, matches } = result;
  return (
    <Panel className="flow">
      <h2>Pathway matches</h2>
      <p>
        We compare your saved passports and answers with the conditions on file. The
        issuing authority decides eligibility.
      </p>
      <SidePanel title="Update matching details">
        <JsonForm
          action="/api/profile/matches"
          method="PUT"
          transform={(form) =>
            Object.fromEntries(
              [...form]
                .filter(([, value]) => value !== '')
                .map(([key, value]) => [
                  key,
                  ['age', 'stayDays', 'dependants', 'points'].includes(key)
                    ? Number(value)
                    : value,
                ]),
            )
          }
        >
          <Field label="Country of residence">
            <CountryPicker name="residence" defaultValue={answers.residence || ''} />
          </Field>
          <Field label="Main travel purpose">
            <Select
              name="tripPurpose"
              defaultValue={answers.tripPurpose || ''}
              options={[
                '',
                'tourism',
                'business_visitor',
                'family_visit',
                'study',
                'employment',
                'digital_nomad',
                'transit',
              ].map((v) => [v, v.replaceAll('_', ' ') || 'Unspecified'])}
            />
          </Field>
          {[
            ['age', 'Age in years'],
            ['stayDays', 'Planned stay in days'],
            ['dependants', 'Accompanying dependants'],
            ['points', 'Points for the route'],
          ].map(([key, label]) => (
            <Field key={key} label={label}>
              <Input
                name={key}
                type="number"
                min={0}
                defaultValue={answers[key] ?? ''}
              />
            </Field>
          ))}
          {[
            ['offer', 'Job offer'],
            ['admission', 'Admission letter'],
            ['sponsorship', 'Sponsor'],
          ].map(([key, label]) => (
            <Field key={key} label={label}>
              <Select
                name={key}
                defaultValue={answers[key] || ''}
                options={[
                  ['', 'Unspecified'],
                  ['Yes', 'Yes'],
                  ['No', 'No'],
                ]}
              />
            </Field>
          ))}
          <Button type="submit">Update matches</Button>
        </JsonForm>
      </SidePanel>
      {['Matches listed conditions', 'More information needed', 'Does not match'].map(
        (state) => {
          const group = matches.filter((match) => match.state === state);
          return (
            <SidePanel key={state} title={state + ' (' + group.length + ')'}>
              <LoadingRegion
                label="Updating pathway matches"
                variant="rows"
                sources={[
                  { path: '/api/profile/matches' },
                  { path: '/api/profile/passports' },
                  { path: '/profile', method: 'POST' },
                ]}
              >
                {group.length ? (
                  group.map((match) => (
                    <p key={match.id}>
                      <Link to={'/pathway/' + match.id}>
                        {match.country} · {match.title}
                      </Link>
                      <br />
                      {match.conditions
                        .map(
                          (condition) =>
                            condition.label +
                            ' (' +
                            ({ met: 'met', unknown: 'unconfirmed', unmet: 'unmet' }[
                              condition.state
                            ] ?? condition.state) +
                            ')',
                        )
                        .join(', ')}
                      {Object.entries(match.estimate?.totals || {}).length > 0 && (
                        <>
                          <br />
                          Known fees for your party ·{' '}
                          {Object.entries(match.estimate?.totals || {})
                            .map(([currency, total]) => formatCurrency(total, currency))
                            .join(', ')}
                        </>
                      )}
                    </p>
                  ))
                ) : (
                  <p>No pathways in this group.</p>
                )}
              </LoadingRegion>
            </SidePanel>
          );
        },
      )}
    </Panel>
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';
export const handle = { screen: 'profile', private: true };
