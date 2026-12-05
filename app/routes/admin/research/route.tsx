import { Skeleton } from '@/components/skeleton.tsx';
import { FormProgress } from '@/components/ui.tsx';
import { PendingForm as Form } from '@/components/ui.tsx';
import { countryName, CountryPicker } from '@/components/countries.ts';
import { SidePanel } from '@/components/side-panel.tsx';
import {
  Button,
  Checkbox,
  ErrorMessage,
  Field,
  Input,
  JsonForm,
  Panel,
  Select,
  TextArea,
} from '@/components/ui.tsx';
import { DataTable } from '@/routes/admin/components/tables.tsx';
import { createPathway } from '@/routes/api/pathways/functions/index.ts';
import {
  getResearchJob,
  listResearchModels,
} from '@/routes/api/research/functions/index.ts';
import { apiRequest, memberResource } from '@/routes/api/shared/resource.ts';
import { useEffect, useState } from 'react';
import {
  data,
  redirect,
  useActionData,
  useFetcher,
  useLoaderData,
  useRevalidator,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from 'react-router';

export async function loader(args: LoaderFunctionArgs) {
  return {
    config: await memberResource(
      args,
      '/api/admin/research/models',
      listResearchModels,
    ),
    job: await memberResource(args, '/api/admin/research/job', getResearchJob),
  };
}

export async function action(args: ActionFunctionArgs) {
  const form = await args.request.formData();
  const candidate = JSON.parse(String(form.get('candidate')));
  const values = Object.fromEntries(form);
  const payload = {
    ...candidate.values,
    ...values,
    country_code: candidate.country,
    passport_countries: form.getAll('passport_countries'),
    requirements: candidate.values.requirements || [],
    published: form.get('published') === 'on',
    research: {
      model: form.get('model'),
      proofs: candidate.proofs,
      exemptions: candidate.exemptions,
    },
  };
  const response = await apiRequest(
    args,
    '/api/admin/pathways',
    createPathway,
    'POST',
    payload,
  );
  const result = (await response.json()) as any;
  return response.ok
    ? redirect('/admin/pathways')
    : data(result, { status: response.status });
}

export default function Research() {
  const { config, job } = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>() as any;
  const revalidator = useRevalidator();
  const preference = useFetcher();
  const [dropped, setDropped] = useState<string[]>([]);
  useEffect(() => {
    if (!job?.active) return;
    const timer = setInterval(() => {
      if (revalidator.state === 'idle') void revalidator.revalidate();
    }, 3000);
    return () => clearInterval(timer);
  }, [job?.active, revalidator]);
  if (!config) return null;
  return (
    <div className="stack">
      <Panel className="flow">
        <h2>AI pathway research</h2>
        <ErrorMessage message={result?.error} />
        <JsonForm
          action="/api/admin/research/job"
          transform={(form) => ({
            country: form.get('country'),
            model: form.get('model'),
            routes: job?.country === form.get('country') ? job.routes || [] : [],
            completed: job?.country === form.get('country') ? job.completed || [] : [],
          })}
        >
          <div className="fields">
            <Field label="Country">
              <CountryPicker name="country" defaultValue={job?.country || ''} />
            </Field>
            <Field label="OpenRouter model">
              <Select
                name="model"
                onChange={(model: string) =>
                  preference.submit(
                    { model },
                    {
                      action: '/api/admin/research/preference',
                      method: 'PUT',
                      encType: 'application/json',
                    },
                  )
                }
                searchable
                defaultValue={
                  job?.model || config.preferred || config.models[0]?.id || ''
                }
                options={config.models.map((m) => [m.id, m.name])}
              />
            </Field>
          </div>
          {preference.state !== 'idle' && (
            <FormProgress label="Saving model preference" />
          )}
          {!config.configured && (
            <p>Set OPENROUTER_API_KEY on the server to enable live research.</p>
          )}
          <Button type="submit" disabled={!config.configured || job?.active}>
            {job?.routes?.length ? 'Continue research' : 'Research pathways'}
          </Button>
        </JsonForm>
        {job?.active && (
          <JsonForm
            action="/api/admin/research/job"
            method="PATCH"
            transform={() => ({ id: job.id })}
          >
            <Button type="submit" className="button button-outline">
              Pause research
            </Button>
          </JsonForm>
        )}
      </Panel>
      {job && (
        <Panel>
          <h2>{job.active ? 'Research in progress' : 'Research activity'}</h2>
          <ul className="files">
            {job.activity?.map((event) => (
              <li key={event.rowid}>{event.message}</li>
            ))}
          </ul>
        </Panel>
      )}
      <section className="flow actions">
        <h2>Review pathways</h2>
        <p className="muted">
          Confidence scores are model estimates. Check the linked evidence before
          saving. Edits are kept in this browser tab.
        </p>
        <div id="research-list" tabIndex={-1}>
          {!job?.routes?.length && !job?.active && <p>No pathways awaiting review.</p>}
          {job?.active && (
            <Skeleton
              label="Researching pathways, existing results remain available"
              variant="rows"
              count={2}
            />
          )}
          {job?.routes
            ?.filter((candidate) => !dropped.includes(candidate.key))
            .map((candidate) => (
              <SidePanel
                key={candidate.key}
                title={candidate.values.title + ' · ' + countryName(candidate.country)}
              >
                <details>
                  <summary>Source evidence</summary>
                  <DataTable
                    headings={['Field', 'Evidence', 'Confidence', 'Source']}
                    rows={Object.entries(candidate.proofs || {}).map(
                      ([key, proof]: [string, any]) => [
                        key,
                        proof.reason,
                        Math.round(proof.confidence * 100) + '%',
                        <a
                          className="source"
                          href={proof.source}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Official source
                        </a>,
                      ],
                    )}
                  />
                </details>
                <Form method="post" className="flow">
                  <input
                    type="hidden"
                    name="candidate"
                    value={JSON.stringify(candidate)}
                  />
                  <input type="hidden" name="model" value={job.model} />
                  <Field label="Title">
                    <Input
                      name="title"
                      defaultValue={candidate.values.title}
                      required
                      maxLength={100}
                    />
                  </Field>
                  <Field label="Purpose">
                    <Select
                      name="category"
                      defaultValue={candidate.values.category || 'Visit'}
                      options={[
                        'Study',
                        'Work',
                        'Visit',
                        'Residency',
                        'Citizenship',
                      ].map((v) => [v, v])}
                    />
                  </Field>
                  <Field label="Summary">
                    <TextArea
                      name="summary"
                      defaultValue={candidate.values.summary || ''}
                      maxLength={400}
                      required
                    />
                  </Field>
                  <Field label="Eligibility">
                    <TextArea
                      name="eligibility"
                      defaultValue={candidate.values.eligibility || ''}
                      maxLength={1200}
                      required
                    />
                  </Field>
                  <Field label="Listed passports">
                    <CountryPicker
                      name="passport_countries"
                      multiple
                      defaultValue={candidate.values.passport_countries || []}
                    />
                  </Field>
                  <Field label="Official source">
                    <Input
                      name="source"
                      type="url"
                      defaultValue={candidate.values.source || ''}
                      required
                      maxLength={600}
                    />
                  </Field>
                  <Field label="Source review date">
                    <Input
                      name="reviewed_on"
                      type="date"
                      required
                      defaultValue={candidate.values.reviewed_on || ''}
                    />
                  </Field>
                  <ul className="checklist">
                    {candidate.values.requirements?.map((step) => (
                      <li key={step.id}>
                        <strong>{step.label}</strong>
                        <p>{step.detail}</p>
                      </li>
                    ))}
                  </ul>
                  <Checkbox name="published" label="Publish in directory" />
                  <Button type="submit">Save pathway</Button>
                  <Button
                    className="text-action"
                    onClick={() => setDropped([...dropped, candidate.key])}
                  >
                    Drop candidate
                  </Button>
                </Form>
              </SidePanel>
            ))}
        </div>
      </section>
    </div>
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';
