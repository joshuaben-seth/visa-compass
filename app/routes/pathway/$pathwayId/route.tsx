import { PendingForm as Form } from '@/components/ui.tsx';
import { CountryPicker, countryName } from '@/components/countries.ts';
import { Icon } from '@/components/icon.tsx';
import { CountryPrint } from '@/components/pathway-card.tsx';
import {
  Button,
  ErrorMessage,
  Field,
  JsonForm,
  Modal,
  PageHead,
  Panel,
  TextArea,
} from '@/components/ui.tsx';
import { Upgrade } from '@/components/upgrade.tsx';
import { formatDate } from '@/lib/format.ts';
import { useSession } from '@/lib/session.ts';
import { openPathwayDetails } from '@/routes/api/pathways/functions/index.ts';
import { createApplication } from '@/routes/api/plans/functions/index.ts';
import { apiRequest } from '@/routes/api/shared/resource.ts';
import { SignIn } from '@/routes/sign-in/route.tsx';
import { factGroups } from '@shared/pathway-facts.ts';
import { hasPreparationChecklist } from '@shared/preparation.ts';
import { useEffect, useState } from 'react';
import {
  Link,
  data,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
  useParams,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from 'react-router';

export async function loader(args: LoaderFunctionArgs) {
  const response = await apiRequest(
    args,
    '/api/pathways/' + args.params.pathwayId + '/open',
    openPathwayDetails,
    'POST',
    {},
  );
  const result = (await response.json()) as any;
  if (!response.ok && !result.gate)
    throw data(result.error, { status: response.status });
  return data(result, { headers: response.headers });
}

export async function action(args: ActionFunctionArgs) {
  const form = await args.request.formData();
  const response = await apiRequest(args, '/api/plans', createApplication, 'POST', {
    pathwayId: args.params.pathwayId,
    passport: form.get('passport') || undefined,
  });
  const result = (await response.json()) as any;
  return response.ok
    ? redirect('/plan/' + result.id)
    : data(result, { status: response.status });
}

export default function Pathway() {
  const result = useLoaderData<typeof loader>() as any;
  const error = useActionData<typeof action>() as any;
  const session = useSession();
  const { pathwayId } = useParams();
  const navigation = useNavigation();
  const [revalidation, setRevalidation] = useState(false);
  useEffect(() => {
    if (result.gate === 'signup')
      sessionStorage.setItem('vc-return', 'pathway/' + pathwayId);
  }, [result.gate, pathwayId]);
  if (result.gate === 'signup')
    return (
      <>
        <PageHead title={result.title} />
        <SignIn title="Create a free account to read this pathway." />
      </>
    );
  if (result.gate === 'subscription')
    return <Upgrade error={result} intent={'pathway/' + pathwayId} />;
  if (error?.gate === 'subscription')
    return <Upgrade error={error} intent={'prepare/' + result.pathway.id} />;
  const p = result.pathway;
  const checklistAvailable = hasPreparationChecklist(p);
  const preparationAvailable = checklistAvailable && !p.informationOnly;
  return (
    <>
      <Link className="back" to="/explore">
        <Icon name="back" />
        Explore pathways
      </Link>
      <header className="pathway-heading">
        <div>
          <p className="country-name">{countryName(p.country_code)}</p>
          <h1>{p.title}</h1>
          <p className="category">{p.category}</p>
        </div>
        <CountryPrint pathway={p} className="overview-print" />
      </header>
      {result.remaining !== null && (
        <p className="muted">
          {result.remaining} {result.remaining === 1 ? 'pathway view' : 'pathway views'}{' '}
          {session.user ? 'available in your allowance.' : 'left before signup.'}
        </p>
      )}
      <div className="layout">
        <div className="stack">
          <Panel className="flow">
            <h2>Overview</h2>
            <p>{p.summary}</p>
            <h3>Eligibility to check</h3>
            <p>
              {p.eligibility ||
                'Eligibility requirements are unconfirmed. Request manual help to check your circumstances.'}
            </p>
            {p.passport_countries?.length > 0 ? (
              <p>
                <strong>Listed passport countries</strong>{' '}
                {p.passport_countries.map(countryName).join(', ')}
              </p>
            ) : (
              <p>Eligible passport countries are unspecified.</p>
            )}
          </Panel>
          <Panel>
            <h2>
              {checklistAvailable ? 'Preparation checklist' : 'Programme guidance'}
            </h2>
            {!checklistAvailable && (
              <p className="muted">
                A preparation checklist is not available for this pathway yet. Check the
                official guidance for application requirements.
              </p>
            )}
            <ul className="checklist">
              {p.requirements.map((item: import('@shared/types.ts').ChecklistItem) => (
                <li key={item.id}>
                  <strong>{item.label}</strong>
                  <p className="muted">{item.detail}</p>
                  {item.source && (
                    <a
                      className="source"
                      href={item.source}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Official guidance
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </Panel>
        </div>
        <div className="stack">
          <Panel className="flow">
            <h3>Prepare your application</h3>
            <ErrorMessage message={error?.error} />
            {preparationAvailable ? (
              <>
                <p className="muted">
                  Save these steps, add documents, and get updates for this pathway.
                </p>
                {session.user ? (
                  <Form method="post" className="flow">
                    {(p.passport_countries?.length || error?.passportChoices) && (
                      <Field label="Passport country">
                        <CountryPicker
                          name="passport"
                          codes={error?.passportChoices || p.passport_countries}
                          placeholder="Choose your passport"
                        />
                      </Field>
                    )}
                    <Button
                      type="submit"
                      disabled={navigation.state !== 'idle' || p.informationOnly}
                    >
                      Prepare application
                    </Button>
                  </Form>
                ) : (
                  <Link
                    className="button"
                    to="/sign-in"
                    onClick={() =>
                      sessionStorage.setItem('vc-return', 'pathway/' + p.id)
                    }
                  >
                    Prepare application
                  </Link>
                )}
              </>
            ) : (
              <p className="muted">
                {checklistAvailable
                  ? 'Preparation is unavailable while this pathway has no current source.'
                  : 'Preparation will be available when a checklist has been added and reviewed.'}
              </p>
            )}
          </Panel>
          <Panel className="flow">
            <h2>Pathway conditions</h2>
            {factGroups.map(([group, fields]) => {
              const entries = fields.filter(
                ([key, , type]) => type !== 'currency' && p.facts?.[key] != null,
              );
              return (
                entries.length > 0 && (
                  <section key={group}>
                    <h3>{group}</h3>
                    <dl className="visa-facts">
                      {entries.map(([key, label, type]) => (
                        <div key={key}>
                          <dt>{label}</dt>
                          <dd>
                            {type === 'money'
                              ? (p.facts[key.replace('_amount', '_currency')] || '') +
                                ' '
                              : ''}
                            {p.facts[key]}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                )
              );
            })}
            <section className="flow">
              <h3>Estimated costs</h3>
              {p.facts?.fee_amount != null ? (
                <p>
                  Known application fee {p.facts.fee_currency || ''}{' '}
                  {p.facts.fee_amount}. Additional charges depend on your circumstances.
                </p>
              ) : (
                <p>
                  The government fee or other required charges are unconfirmed. A total
                  is unavailable.
                </p>
              )}
              {p.facts?.funds_amount != null && (
                <p>
                  Proof of funds is money you may need to show. It is excluded from the
                  amount payable.
                </p>
              )}
            </section>
            {p.fees && <p>{p.fees}</p>}
            <p>{p.timing || 'Processing time is unconfirmed.'}</p>
            {p.source && (
              <a className="source" href={p.source} target="_blank" rel="noreferrer">
                Read official guidance
              </a>
            )}
          </Panel>
          <Panel className="flow">
            <h3>Information and manual help</h3>
            <p>
              Some details may still need checking. Published information can be
              incomplete. Use the official guidance or request help from our team before
              applying.
            </p>
            <p>Source last reviewed: {formatDate(p.reviewed_on)}</p>
            {p.variants?.some(
              (variant: { provider: string }) => variant.provider === 'nomadterminal',
            ) && (
              <p>
                Data:{' '}
                <a
                  href="https://nomadterminal.com/visas/"
                  target="_blank"
                  rel="noreferrer"
                >
                  Digital Nomad Visa Tracker by Nomad Terminal
                </a>
                , CC BY 4.0. Adapted for VisaCompass.
              </p>
            )}
            <Button
              className="button button-outline"
              onClick={() => setRevalidation(true)}
            >
              Request manual help
            </Button>
          </Panel>
        </div>
      </div>
      {revalidation && (
        <Modal title="Request manual help" onClose={() => setRevalidation(false)}>
          {session.user ? (
            <JsonForm
              action={'/api/pathways/' + p.id + '/validation-requests'}
              onSuccess={() => setRevalidation(false)}
            >
              <Field label="What would you like us to check?">
                <TextArea name="reason" maxLength={600} rows={3} />
              </Field>
              <Button type="submit">Send request</Button>
            </JsonForm>
          ) : (
            <Link
              className="button"
              to="/sign-in"
              onClick={() => sessionStorage.setItem('vc-return', 'pathway/' + p.id)}
            >
              Sign in
            </Link>
          )}
        </Modal>
      )}
    </>
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';

export const handle = { screen: 'pathway', private: false, idParam: 'pathwayId' };
