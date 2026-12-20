import { LoadingImage } from '@/components/loading-image.tsx';
import { PendingForm as Form } from '@/components/ui.tsx';
import { LoadingRegion } from '@/components/loading-region.tsx';
import { CountryPicker, countryName } from '@/components/countries.ts';
import { FormDialog } from '@/components/form-dialog.tsx';
import { ImageField } from '@/components/image-field.tsx';
import {
  Button,
  DocumentLink,
  ErrorMessage,
  Field,
  FileField,
  Input,
  JsonForm,
  Modal,
  Panel,
} from '@/components/ui.tsx';
import { useSession } from '@/lib/session.ts';
import { getBillingStatus } from '@/routes/api/billing/functions/index.ts';
import { maxPassportSize } from '@/routes/api/documents/helpers/storage.ts';
import { uploadForm } from '@/routes/api/documents/helpers/upload-form.ts';
import { listApplications } from '@/routes/api/plans/functions/index.ts';
import {
  getProfile,
  getProfileMatches,
  uploadPassport,
} from '@/routes/api/profile/functions/index.ts';
import { memberResource, requireActionOrigin } from '@/routes/api/shared/resource.ts';
import { CheckoutButton } from '@/routes/plan/$planId/components/services.tsx';
import { MatchesPanel } from '@/routes/profile/matches/route.tsx';
import { SignIn } from '@/routes/sign-in/route.tsx';
import catalog from '@shared/countries.json';
import { useState } from 'react';
import {
  Link,
  data,
  useActionData,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from 'react-router';

export async function loader(args: LoaderFunctionArgs) {
  const profile = await memberResource(args, '/api/profile', getProfile);
  if (!profile) return null;
  const [plans, billing, matches] = await Promise.all([
    memberResource(args, '/api/plans', listApplications),
    memberResource(args, '/api/billing/status', getBillingStatus),
    memberResource(args, '/api/profile/matches', getProfileMatches),
  ]);
  return { profile, plans, billing, matches };
}

export async function action(args: ActionFunctionArgs) {
  requireActionOrigin(args.request);
  const parsed = await uploadForm(args, maxPassportSize);
  if (!parsed.form) return data({ error: parsed.error }, { status: parsed.status });
  const form = parsed.form;
  const file = form.get('passport-file');
  const country = String(form.get('country'));
  if (!(file instanceof File) || !file.size)
    return data({ error: 'Choose a passport file.' }, { status: 400 });
  if (file.size > maxPassportSize)
    return data({ error: 'Choose a passport file up to 10 MB.' }, { status: 413 });
  const headers = new Headers(args.request.headers);
  headers.delete('Content-Length');
  headers.set('Origin', args.url.origin);
  headers.set('Content-Type', file.type);
  headers.set('X-Filename', encodeURIComponent(file.name));
  const response = await uploadPassport({
    ...args,
    params: { country },
    request: new Request(new URL('/api/profile/passports/' + country, args.url), {
      method: 'PUT',
      headers,
      body: await file.arrayBuffer(),
    }),
  });
  return data(await response.json(), { status: response.status });
}

function IdentityFields({
  profile,
}: {
  profile: import('@/routes/api/shared/http.ts').ResponseValue<
    Awaited<ReturnType<typeof getProfile>>
  >;
}) {
  return (
    <>
      <Field label="Your name">
        <Input name="name" defaultValue={profile.name} maxLength={80} required />
      </Field>
      <ImageField name="photo" label="Profile photo" width={384} />
    </>
  );
}

export default function Profile() {
  const result = useLoaderData<typeof loader>();
  const session = useSession();
  const error = useActionData<typeof action>() as { error?: string } | undefined;
  const [editing, setEditing] = useState(false);
  const [addingPassport, setAddingPassport] = useState(false);
  const preferencesPanel = (
    <Panel className="flow">
      <h2>Pathway preferences</h2>
      <p className="muted">
        Choose your destinations, purpose, timing and preparation budget.
      </p>
      <Link className="source" to="/profile/preferences">
        Edit preferences
      </Link>
    </Panel>
  );
  if (!result)
    return (
      <div className="stack">
        <SignIn title="Sign in to see your profile" />
        {preferencesPanel}
      </div>
    );
  const { profile, billing, matches } = result;
  const plans = result.plans ?? [];
  const initials = profile.name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => Array.from(part)[0])
    .join('');
  const date = (value: string | number) =>
    new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(new Date(value));
  const passportForm = (
    <Form method="post" encType="multipart/form-data" className="flow">
      <Field label="Issuing country">
        <CountryPicker
          name="country"
          codes={catalog
            .filter((country) => !profile.passports.includes(country.code))
            .map((country) => country.code)}
          placeholder="Choose a country"
        />
      </Field>
      <FileField name="passport-file" label="Passport copy" />
      <div>
        <Button type="submit">Save passport</Button>
      </div>
    </Form>
  );
  return (
    <div className="profile-page">
      <header className="profile-cover">
        <div className="profile-avatar" aria-hidden="true">
          {profile.photo ? (
            <LoadingImage
              key={profile.photo}
              src={profile.photo}
              alt=""
              thumbnail
              className="profile-photo"
            />
          ) : (
            initials
          )}
        </div>
        <div className="profile-heading">
          <LoadingRegion
            label="Updating profile name"
            variant="lines"
            count={1}
            sources={[{ path: '/api/profile', exact: true }]}
          >
            <h1 translate="no">{profile.name || 'Your profile'}</h1>
          </LoadingRegion>
          <p translate="no">{session.user?.email}</p>
          <small>
            Member since{' '}
            {new Intl.DateTimeFormat(undefined, {
              month: 'long',
              year: 'numeric',
            }).format(new Date(profile.created_at))}
          </small>
        </div>
        <Button className="button button-outline" onClick={() => setEditing(true)}>
          Edit profile
        </Button>
      </header>
      <ErrorMessage message={error?.error} />
      <dl className="profile-stats">
        {[
          [profile.viewed, 'Pathways viewed'],
          [plans.length, 'Open applications'],
          [plans.reduce((sum, plan) => sum + plan.complete, 0), 'Steps completed'],
          [profile.files, 'Saved documents'],
        ].map(([value, label]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="profile-columns">
        <div className="stack">
          <section className="profile-section">
            <h2>Applications in progress</h2>
            {plans.length ? (
              <ul className="files">
                {plans.map((plan) => (
                  <li key={plan.id} className="application-progress">
                    <div className="row between">
                      <Link className="source" to={'/plan/' + plan.id}>
                        {plan.snapshot.title}
                      </Link>
                      <small>{countryName(plan.snapshot.country_code)}</small>
                    </div>
                    <progress
                      aria-label="Completed steps"
                      value={plan.complete}
                      max={plan.total || 1}
                    />
                    <small>
                      {plan.complete} of {plan.total} steps complete
                    </small>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">
                Start a checklist to track your application here.{' '}
                <Link className="source" to="/">
                  Explore pathways
                </Link>
              </p>
            )}
          </section>
          <section className="profile-section">
            <h2>Recently considered</h2>
            {profile.history.length ? (
              <ul className="files">
                {profile.history.map((pathway) => (
                  <li key={pathway.id}>
                    <Link className="source" to={'/pathway/' + pathway.id}>
                      {pathway.title}
                    </Link>
                    <p className="muted">
                      {countryName(pathway.country)} · Viewed{' '}
                      {date(pathway.last_viewed)}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">
                The pathways you open while signed in appear here.
              </p>
            )}
          </section>
        </div>
        <div className="stack">
          <section className="profile-section passport-section">
            <h2>My passports</h2>
            {profile.passportFiles.length ? (
              <>
                <LoadingRegion
                  label="Updating passports"
                  sources={[
                    { path: '/api/profile/passports' },
                    { path: '/profile', method: 'POST' },
                  ]}
                  variant="rows"
                  count={2}
                >
                  <ul className="files">
                    {profile.passportFiles.map((file) => (
                      <li key={file.country_code} className="passport-record">
                        <div>
                          <strong>{countryName(file.country_code)}</strong>
                        </div>
                        <div className="row">
                          {file.id ? (
                            <DocumentLink
                              file={{
                                id: file.id,
                                name: file.name ?? 'Passport',
                                mime: file.mime ?? undefined,
                              }}
                            />
                          ) : (
                            <Button
                              className="button button-outline"
                              onClick={() => setAddingPassport(true)}
                            >
                              Upload copy
                            </Button>
                          )}
                          <JsonForm
                            action={'/api/profile/passports/' + file.country_code}
                            method="DELETE"
                          >
                            <Button type="submit" className="text-action">
                              Remove
                            </Button>
                          </JsonForm>
                        </div>
                      </li>
                    ))}
                  </ul>
                </LoadingRegion>
                <Button
                  className="button button-outline"
                  onClick={() => setAddingPassport(true)}
                >
                  Add another passport
                </Button>
              </>
            ) : (
              passportForm
            )}
          </section>
          <section className="profile-section">
            <h2>Suggested pathways</h2>
            {profile.suggestions.length ? (
              <LoadingRegion
                label="Updating suggested pathways"
                sources={[
                  { path: '/api/profile/passports' },
                  { path: '/profile', method: 'POST' },
                ]}
                variant="rows"
              >
                <ul className="files">
                  {profile.suggestions.map((pathway) => (
                    <li key={pathway.id}>
                      <Link className="source" to={'/pathway/' + pathway.id}>
                        {pathway.title}
                      </Link>
                      <p className="muted">
                        {countryName(pathway.country)} · {pathway.category} ·{' '}
                        {pathway.passport_match
                          ? 'Passport listed in pathway guidance'
                          : pathway.interest_match
                            ? 'Based on recent views. Check passport requirements.'
                            : 'Check passport requirements'}
                      </p>
                    </li>
                  ))}
                </ul>
              </LoadingRegion>
            ) : (
              <p className="muted">
                You have explored all current suggestions.{' '}
                <Link className="source" to="/">
                  Browse all pathways
                </Link>
              </p>
            )}
          </section>
        </div>
      </div>
      {preferencesPanel}
      <MatchesPanel result={matches} />
      <Panel className="flow">
        <h2>Account</h2>
        <p>{billing?.paid ? 'Monthly subscriber' : 'Free account'}</p>
        <div className="row">
          {billing?.canManage && (
            <CheckoutButton
              action="/api/billing/portal"
              payload={{}}
              label="Manage subscription and payment methods"
            />
          )}
          {session.user?.role === 'admin' && (
            <Link className="button button-outline" to="/admin">
              Open backoffice
            </Link>
          )}
          <Form method="post" action="/sign-out">
            <Button type="submit" className="button button-outline">
              Sign out
            </Button>
          </Form>
        </div>
      </Panel>
      {editing && (
        <FormDialog
          title="Edit profile"
          action="/api/profile"
          method="PATCH"
          submitLabel="Save changes"
          onClose={() => setEditing(false)}
          transform={(fields) => ({
            name: fields.get('name'),
            ...(fields.get('photo') && { photo: fields.get('photo') }),
          })}
        >
          <IdentityFields profile={profile} />
        </FormDialog>
      )}
      {addingPassport && (
        <Modal title="Add passport" onClose={() => setAddingPassport(false)}>
          {passportForm}
        </Modal>
      )}
    </div>
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';

export const handle = { screen: 'profile', private: true };
