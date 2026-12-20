import { formatCurrency } from '@/lib/format.ts';
import { PendingForm as Form } from '@/components/ui.tsx';
import { LoadingRegion } from '@/components/loading-region.tsx';
import { CountryPicker, countryName } from '@/components/countries.ts';
import { FormDialog } from '@/components/form-dialog.tsx';
import { Icon } from '@/components/icon.tsx';
import { SidePanel } from '@/components/side-panel.tsx';
import { maxSize } from '@/routes/api/documents/helpers/storage.ts';
import { uploadForm } from '@/routes/api/documents/helpers/upload-form.ts';
import {
  Button,
  Checkbox,
  DocumentLink,
  ErrorMessage,
  Field,
  FileField,
  JsonForm,
  Modal,
  Panel,
  SignInRequired,
  TextArea,
} from '@/components/ui.tsx';
import {
  attachChecklistDocument,
  deleteApplication,
  getApplication,
  getApplicationSupport,
  listApplicationServices,
} from '@/routes/api/plans/functions/index.ts';
import {
  apiRequest,
  memberResource,
  requireActionOrigin,
} from '@/routes/api/shared/resource.ts';
import { ServicePanel } from '@/routes/plan/$planId/components/services.tsx';
import { useState } from 'react';
import {
  Link,
  data,
  redirect,
  useActionData,
  useFetcher,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from 'react-router';

export async function loader(args: LoaderFunctionArgs) {
  const plan = await memberResource(
    args,
    '/api/plans/' + args.params.planId + '?include=support',
    getApplication,
  );
  if (!plan) return null;
  const [services, support] = await Promise.all([
    memberResource(
      args,
      '/api/plans/' + args.params.planId + '/services',
      listApplicationServices,
    ),
    memberResource(
      args,
      '/api/plans/' + args.params.planId + '/support',
      getApplicationSupport,
    ),
  ]);
  return { plan, services, support };
}

export async function action(args: ActionFunctionArgs) {
  requireActionOrigin(args.request);
  const parsed = await uploadForm(args, maxSize);
  if (!parsed.form) return data({ error: parsed.error }, { status: parsed.status });
  const fields = parsed.form;
  if (fields.get('intent') === 'delete') {
    const response = await apiRequest(
      args,
      '/api/plans/' + args.params.planId,
      deleteApplication,
      'DELETE',
      {},
    );
    if (response.ok) return redirect('/plans');
    return data(await response.json(), { status: response.status });
  }
  const file = fields.get('document');
  if (!(file instanceof File) || !file.size)
    return data({ error: 'Choose a file.' }, { status: 400 });
  if (file.size > maxSize)
    return data({ error: 'Choose a file under 1 MB.' }, { status: 413 });
  const headers = new Headers(args.request.headers);
  headers.delete('Content-Length');
  headers.set('Origin', args.url.origin);
  headers.set('Content-Type', file.type || 'application/octet-stream');
  headers.set('X-Filename', encodeURIComponent(file.name));
  if (fields.get('tag')) headers.set('X-Document-Tag', String(fields.get('tag')));
  const response = await attachChecklistDocument({
    ...args,
    params: { ...args.params, itemId: String(fields.get('itemId')) },
    request: new Request(
      new URL(
        '/api/plans/' + args.params.planId + '/documents/' + fields.get('itemId'),
        args.url,
      ),
      { method: 'POST', headers, body: await file.arrayBuffer() },
    ),
  });
  return data(await response.json(), { status: response.status });
}

function Check({
  planId,
  item,
  checked,
  disabled,
}: {
  planId: string;
  item: import('@shared/types.ts').ChecklistItem;
  checked: boolean;
  disabled: boolean;
}) {
  const fetcher = useFetcher();
  return (
    <Checkbox
      className="check-title"
      label={item.label}
      checked={fetcher.formData ? fetcher.formData.get('complete') === 'true' : checked}
      disabled={disabled || fetcher.state !== 'idle'}
      aria-busy={fetcher.state !== 'idle'}
      onChange={(e) =>
        fetcher.submit(
          { complete: e.target.checked },
          {
            action: '/api/plans/' + planId + '/checks/' + item.id,
            method: 'PUT',
            encType: 'application/json',
          },
        )
      }
    />
  );
}

export default function Application() {
  const result = useLoaderData<typeof loader>();
  const error = useActionData<typeof action>() as any;
  const [upload, setUpload] = useState<import('@shared/types.ts').ChecklistItem | null>(
    null,
  );
  const [editingNote, setEditingNote] = useState<string | null>(null);
  if (!result) return <SignInRequired />;
  const { plan, services, support } = result;
  const { pathway, completed, documents, notes, editable } = plan;
  const source =
    pathway.source || pathway.requirements.find((item) => item.source)?.source;
  return (
    <>
      <Link className="back" to="/plans">
        <Icon name="back" />
        Applications
      </Link>
      <header className="pathway-heading">
        <div>
          <p className="country-name">
            {countryName(pathway.country_code || pathway.country)}
          </p>
          <h1>{pathway.title}</h1>
          <p className="category">{pathway.category}</p>
        </div>
      </header>
      <ErrorMessage message={error?.error} />
      <div className="layout">
        <div className="stack">
          {!editable && (
            <Panel>
              <p>This application is read-only.</p>
              {plan.canChoose && (
                <JsonForm action={'/api/plans/' + plan.id + '/choose'}>
                  <Button type="submit">Choose as editable application</Button>
                </JsonForm>
              )}
            </Panel>
          )}
          {plan.latest.revision > pathway.revision && (
            <Panel>
              <p>This pathway has changed since you saved it.</p>
              <JsonForm action={'/api/plans/' + plan.id + '/refresh'}>
                <Field label="Passport country">
                  <CountryPicker
                    name="passport"
                    defaultValue={pathway.application_passport || ''}
                  />
                </Field>
                <Button type="submit">Refresh checklist</Button>
              </JsonForm>
            </Panel>
          )}
          <Panel>
            <h2>Application checklist</h2>
            <LoadingRegion
              label="Refreshing application checklist"
              variant="checklist"
              sources={[{ path: '/api/plans/' + plan.id + '/refresh' }]}
            >
              <ul className="checklist tasks">
                {pathway.requirements.map((item) => (
                  <li key={item.id}>
                    <div className="task-heading">
                      <Check
                        planId={plan.id}
                        item={item}
                        checked={completed.includes(item.id)}
                        disabled={!editable}
                      />
                      {editable && (
                        <div className="task-tools">
                          {item.document && (
                            <Button
                              className="text-action"
                              onClick={() => setUpload(item)}
                            >
                              Add document
                            </Button>
                          )}
                          <Button
                            className="text-action"
                            onClick={() => setEditingNote(item.id)}
                          >
                            {notes?.[item.id] ? 'Edit note' : 'Add note'}
                          </Button>
                        </div>
                      )}
                    </div>

                    <div className="task-content">
                      <p className="muted">{item.detail}</p>
                      {support?.reviews
                        .filter((review) => review.state === 'complete')
                        .map((review) =>
                          review.files
                            .filter(
                              (file) =>
                                file.items?.some((step) => step.id === item.id) &&
                                review.feedback[file.id],
                            )
                            .map((file) => (
                              <div className="step-note" key={review.id + file.id}>
                                <strong>Reviewer feedback · {file.name}</strong>
                                <p className="muted">{review.created_at} UTC</p>
                                <p className="note-text" translate="no">
                                  {review.feedback[file.id]}
                                </p>
                              </div>
                            )),
                        )}
                      {item.passport_countries?.length ? (
                        <p className="muted">
                          For passports from{' '}
                          {item.passport_countries.map(countryName).join(', ')}.
                        </p>
                      ) : null}
                      <LoadingRegion
                        label={'Updating documents for ' + item.label}
                        variant="rows"
                        count={1}
                        sources={[
                          { path: '/plan/' + plan.id, values: { itemId: item.id } },
                          { path: '/api/plans/' + plan.id + '/documents/' + item.id },
                        ]}
                      >
                        {documents.filter((d) => d.item_id === item.id).length > 0 && (
                          <ul className="files">
                            {documents
                              .filter((d) => d.item_id === item.id)
                              .map((file) => (
                                <li key={file.id}>
                                  <DocumentLink file={file} />
                                  <p className="muted">
                                    {Math.max(1, Math.ceil(file.size / 1024))} KB
                                  </p>
                                </li>
                              ))}
                          </ul>
                        )}
                      </LoadingRegion>
                      <LoadingRegion
                        label={'Saving note for ' + item.label}
                        variant="lines"
                        count={2}
                        sources={[
                          {
                            path: '/api/plans/' + plan.id + '/notes/' + item.id,
                            exact: true,
                          },
                        ]}
                      >
                        {notes?.[item.id] && (
                          <p className="step-note note-text" translate="no">
                            {notes[item.id]}
                          </p>
                        )}
                      </LoadingRegion>
                    </div>
                  </li>
                ))}
              </ul>
            </LoadingRegion>
          </Panel>
        </div>
        <div className="stack">
          <Panel className="flow">
            <h3>Application notes</h3>
            <LoadingRegion
              label="Updating application notes"
              variant="lines"
              count={2}
              sources={[{ path: '/api/plans/' + plan.id + '/notes', exact: true }]}
            >
              {plan.note ? (
                <p className="note-text" translate="no">
                  {plan.note}
                </p>
              ) : (
                <p className="muted">
                  Keep dates, questions and other details for this application here.
                </p>
              )}{' '}
            </LoadingRegion>

            {editable && (
              <Button
                className="text-action"
                onClick={() => setEditingNote('application')}
              >
                {plan.note ? 'Edit application notes' : 'Add application notes'}
              </Button>
            )}
          </Panel>
          <Panel className="flow">
            <h3>Application readiness</h3>
            <LoadingRegion
              label="Updating checklist progress"
              variant="lines"
              count={2}
              sources={[
                { path: '/api/plans/' + plan.id + '/checks' },
                { path: '/api/plans/' + plan.id + '/refresh' },
              ]}
            >
              <progress
                value={completed.length}
                max={pathway.requirements.length || 1}
                aria-label="Checklist progress"
              />
              <p>
                {completed.length} of {pathway.requirements.length} steps complete
              </p>
            </LoadingRegion>
            {source && (
              <a className="source" href={source} target="_blank" rel="noreferrer">
                Read official guidance
              </a>
            )}
            {!support?.reviews.length &&
              !services?.orders.some(
                (order) =>
                  ['staff', 'review'].includes(order.service) &&
                  ['checkout', 'paid', 'staff_queue', 'complete'].includes(order.state),
              ) && (
                <Form method="post">
                  <input type="hidden" name="intent" value="delete" />
                  <Button type="submit" className="button button-danger">
                    Delete application
                  </Button>
                </Form>
              )}
          </Panel>
          <ServicePanel
            planId={plan.id}
            services={services}
            documents={documents}
            passport={pathway.application_passport}
          />
          {Boolean(support?.reviews.length) && (
            <Panel className="flow">
              <h3>Staff review history</h3>
              {support?.reviews.map((review) => (
                <SidePanel
                  key={review.id}
                  title={
                    (review.state === 'complete'
                      ? 'Review complete'
                      : 'Awaiting document review') +
                    ' · ' +
                    (review.free
                      ? 'Free review'
                      : formatCurrency(review.fee, review.currency))
                  }
                >
                  <ul className="files">
                    {review.files.map((file) => (
                      <li key={file.id}>
                        <DocumentLink file={file} />
                        {review.feedback?.[file.id] && (
                          <p className="note-text" translate="no">
                            {review.feedback[file.id]}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                </SidePanel>
              ))}
            </Panel>
          )}
          <Panel className="flow">
            <h3>Processing help</h3>
            {support?.enquiry ? (
              <>
                <strong>
                  {support.enquiry.reply ? 'Team reply' : 'Enquiry received'}
                </strong>
                <p translate="no">{support.enquiry.reply || support.enquiry.message}</p>
              </>
            ) : (
              <SidePanel title="Ask about help with your application">
                <JsonForm action={'/api/plans/' + plan.id + '/support'}>
                  <p>
                    Tell us where you need help. We can explore trusted partner options
                    and discuss availability and pricing with you.
                  </p>
                  <input type="hidden" name="kind" value="enquiry" />
                  <Field label="What would you like help with?">
                    <TextArea name="message" maxLength={1000} rows={3} />
                  </Field>
                  <Button type="submit">Send enquiry</Button>
                </JsonForm>
              </SidePanel>
            )}
          </Panel>
        </div>
      </div>
      {editingNote !== null && (
        <FormDialog
          title={editingNote === 'application' ? 'Application notes' : 'Step note'}
          action={
            '/api/plans/' +
            plan.id +
            '/notes' +
            (editingNote === 'application' ? '' : '/' + editingNote)
          }
          method="PUT"
          submitLabel="Save note"
          onClose={() => setEditingNote(null)}
        >
          <Field label="Note">
            <TextArea
              name="note"
              defaultValue={
                editingNote === 'application'
                  ? plan.note || ''
                  : notes?.[editingNote] || ''
              }
              maxLength={4000}
              rows={5}
            />
          </Field>
        </FormDialog>
      )}
      {upload && (
        <Modal title="Add a document" onClose={() => setUpload(null)}>
          <Form method="post" encType="multipart/form-data" className="flow">
            <input type="hidden" name="itemId" value={upload.id} />
            <input type="hidden" name="tag" value={upload.documentTag || ''} />
            <FileField />
            <Button type="submit">Upload file</Button>
          </Form>
        </Modal>
      )}
    </>
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';

export const handle = { screen: 'application', private: true, idParam: 'planId' };
