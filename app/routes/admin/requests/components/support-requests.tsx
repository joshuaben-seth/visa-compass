import { providerDefinitions } from '@shared/visa-providers.ts';
import { countryName } from '@/components/countries.ts';
import { SidePanel } from '@/components/side-panel.tsx';
import {
  Button,
  DocumentLink,
  Field,
  JsonForm,
  Panel,
  Select,
  TextArea,
} from '@/components/ui.tsx';
import type { getSupportDesk } from '@/routes/api/support/functions/index.ts';
import type { ResponseValue } from '@/routes/api/shared/http.ts';
import { formatCurrency } from '@/lib/format.ts';

const statuses: Record<string, string> = {
  queued: 'Awaiting document review',
  payment: 'Awaiting payment confirmation',
  complete: 'Review complete',
  legacy_payment: 'Previous payment under review. Contact the team about this request.',
};

type Support = ResponseValue<Awaited<ReturnType<typeof getSupportDesk>>>;

export function DocumentReview({ review }: { review: Support['reviews'][number] }) {
  return (
    <Panel key={review.id}>
      <SidePanel
        title={
          'Document review · ' +
          review.title +
          ' · ' +
          review.email +
          ' · ' +
          (statuses[review.state] || review.state)
        }
      >
        <p>
          {review.free ? 'Free review' : formatCurrency(review.fee, review.currency)} ·{' '}
          {review.created_at} UTC
        </p>
        <p>Reference {review.id}</p>
        {review.state === 'queued' && (
          <div className="flow">
            <h3>Private provider checks</h3>
            {!review.providerConsent ? (
              <p>Human review only. The customer did not opt into external checks.</p>
            ) : !review.providers.length ? (
              <p>No enabled document check provider is configured.</p>
            ) : (
              <JsonForm action={'/api/admin/support/reviews/' + review.id + '/jobs'}>
                <p>
                  {[
                    review.purpose,
                    review.from && countryName(review.from),
                    review.depart,
                    review.returnDate,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                <Field
                  label="Provider"
                  hint="Sends the selected documents and trip details. Each request creates a separate staff-only report and may incur a provider fee."
                >
                  <Select
                    name="provider"
                    defaultValue={review.providers[0].id}
                    options={review.providers.map((provider) => [
                      provider.id,
                      provider.name,
                    ])}
                  />
                </Field>
                <Button type="submit" className="button button-outline">
                  Send for provider check
                </Button>
              </JsonForm>
            )}
          </div>
        )}
        {review.jobs.map((job) => (
          <details key={job.id}>
            <summary>
              {providerDefinitions[job.provider]?.name} · {job.state} ·{' '}
              {new Date(job.createdAt).toISOString()} · Staff only
            </summary>
            {job.state === 'pending' && (
              <JsonForm action={'/api/admin/support/jobs/' + job.id} method="PUT">
                <Button type="submit">Refresh result</Button>
              </JsonForm>
            )}
            {job.report && (
              <section className="flow" aria-label="Document check results">
                <h4>Document check results</h4>
                <p>
                  This checks document consistency. The issuing authority decides your
                  application.
                </p>
                {typeof job.report.summary === 'string' && <p>{job.report.summary}</p>}
                {job.report.unread?.length > 0 && (
                  <>
                    <h4>Pages to replace</h4>
                    <ul>
                      {job.report.unread.map((page, index) => (
                        <li key={index}>
                          {page.file || 'Combined file'}, page{' '}
                          {page.localPage ?? page.page}
                          {page.text ? ': ' + page.text : ''}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {job.report.findings?.map((finding, index) => (
                  <section key={index}>
                    <h4>{finding.title}</h4>
                    {finding.severity && <p>Priority: {finding.severity}</p>}
                    {finding.why && <p>{finding.why}</p>}
                    {finding.fix && <p>How to fix: {finding.fix}</p>}
                    <ul>
                      {finding.evidence.map((evidence, evidenceIndex) => (
                        <li key={evidenceIndex}>
                          {evidence.file || 'Combined file'}, page{' '}
                          {evidence.localPage ?? evidence.page}
                          {evidence.text ? ': ' + evidence.text : ''}
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
                {!job.report.findings?.length && !job.report.unread?.length && (
                  <p>
                    No consistency issues were reported in the selected files. This does
                    not confirm eligibility or a complete application.
                  </p>
                )}
              </section>
            )}
          </details>
        ))}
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
              {file.items?.map((item) => (
                <strong key={item.id}>{item.label}</strong>
              ))}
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
  );
}

export function ProcessingEnquiry({
  enquiry,
}: {
  enquiry: Support['enquiries'][number];
}) {
  return (
    <Panel>
      <SidePanel
        key={enquiry.plan_id}
        title={'Processing enquiry · ' + enquiry.title + ' · ' + enquiry.email}
      >
        <p>Reference {enquiry.plan_id}</p>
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
    </Panel>
  );
}
