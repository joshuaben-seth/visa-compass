import { SidePanel } from '@/components/side-panel.tsx';
import {
  Button,
  DocumentLink,
  Field,
  Input,
  JsonForm,
  Panel,
  Select,
  TextArea,
} from '@/components/ui.tsx';
import { memberResource } from '@/routes/api/shared/resource.ts';
import { getSupportDesk } from '@/routes/api/support/functions/index.ts';
import { type LoaderFunctionArgs, useLoaderData } from 'react-router';

export async function loader(args: LoaderFunctionArgs) {
  return memberResource(args, '/api/admin/support', getSupportDesk);
}

const statuses: Record<string, string> = {
  queued: 'Awaiting document review',
  payment: 'Awaiting payment confirmation',
  complete: 'Review complete',
  legacy_payment: 'Previous payment under review. Contact the team about this request.',
};
export default function Support() {
  const result = useLoaderData<typeof loader>();
  if (!result) return null;
  return (
    <div className="stack">
      <Panel className="flow">
        <h2>Document reviews</h2>
        <p>{result.usage?.total ?? 0} staff reviews this month</p>
        <SidePanel title="Staff review price">
          <JsonForm action="/api/admin/support/settings" method="PUT">
            <div className="fields">
              <Field
                label="Price per review"
                hint="Leave empty to turn off new staff reviews."
              >
                <Input
                  name="fee"
                  defaultValue={result.settings?.fee ?? ''}
                  inputMode="decimal"
                />
              </Field>
              <Field label="Currency">
                <Select
                  name="currency"
                  defaultValue={result.settings?.currency ?? 'USD'}
                  options={Intl.supportedValuesOf('currency').map((value) => [
                    value,
                    value,
                  ])}
                />
              </Field>
            </div>
            <Button type="submit">Save review settings</Button>
          </JsonForm>
        </SidePanel>
      </Panel>
      {result.reviews.length ? (
        result.reviews.map((review) => (
          <Panel key={review.id}>
            <SidePanel
              title={
                review.title + ' · ' + review.email + ' · ' + statuses[review.state]
              }
            >
              <p>
                {review.free ? 'Free review' : review.currency + ' ' + review.fee} ·{' '}
                {review.created_at} UTC
              </p>
              <JsonForm
                action={'/api/admin/support/reviews/' + review.id}
                method="PUT"
                transform={(form) => ({
                  feedback: Object.fromEntries(
                    review.files.map((file) => [file.id, form.get(file.id)]),
                  ),
                })}
              >
                {review.files.map((file) => (
                  <div className="flow" key={file.id}>
                    <DocumentLink
                      file={file}
                      base={'/api/admin/support/reviews/' + review.id + '/'}
                    />
                    {['queued', 'legacy_payment'].includes(review.state) ? (
                      <Field label={'Feedback for ' + file.name}>
                        <TextArea
                          name={file.id}
                          defaultValue={review.feedback?.[file.id] || ''}
                          required
                          maxLength={2000}
                          rows={2}
                        />
                      </Field>
                    ) : (
                      <span translate="no">{review.feedback?.[file.id] || ''}</span>
                    )}
                  </div>
                ))}
                {['queued', 'legacy_payment'].includes(review.state) && (
                  <Button type="submit">Send document feedback</Button>
                )}
              </JsonForm>
            </SidePanel>
          </Panel>
        ))
      ) : (
        <p>No document reviews requested yet.</p>
      )}
      <Panel className="flow">
        <h2>Processing enquiries</h2>
        {result.enquiries.length ? (
          result.enquiries.map((enquiry) => (
            <SidePanel
              key={enquiry.plan_id}
              title={enquiry.title + ' · ' + enquiry.email}
            >
              <p translate="no">{enquiry.message}</p>
              <JsonForm
                action={'/api/admin/support/enquiries/' + enquiry.plan_id}
                method="PUT"
              >
                <Field label="Reply to applicant">
                  <TextArea
                    name="reply"
                    defaultValue={enquiry.reply}
                    required
                    maxLength={2000}
                    rows={3}
                  />
                </Field>
                <Button type="submit">Send reply</Button>
              </JsonForm>
            </SidePanel>
          ))
        ) : (
          <p>No enquiries yet.</p>
        )}
      </Panel>
    </div>
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';
