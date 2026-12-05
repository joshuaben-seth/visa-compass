import { Skeleton } from '@/components/skeleton.tsx';
import { useRegionPending } from '@/components/loading-region.tsx';
import { FormProgress } from '@/components/ui.tsx';
import { CountryPicker } from '@/components/countries.ts';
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
} from '@/components/ui.tsx';
import type { serviceList } from '@/routes/api/plans/helpers/orders.ts';
import type { DocumentSummary } from '@shared/domain.ts';
import { useEffect } from 'react';
import { useFetcher } from 'react-router';

const names: Record<string, string> = {
  staff: 'Staff document review',
  review: 'Document consistency check',
  filing: 'Government filing',
  difference: 'Government fee difference',
};

export function CheckoutButton({
  action,
  payload,
  label,
}: {
  action: string;
  payload: Record<string, any>;
  label: string;
}) {
  const fetcher = useFetcher<any>();
  useEffect(() => {
    if (fetcher.data?.url) location.assign(fetcher.data.url);
  }, [fetcher.data]);
  return (
    <>
      <Button
        disabled={fetcher.state !== 'idle'}
        aria-busy={fetcher.state !== 'idle'}
        onClick={() =>
          fetcher.submit(payload, {
            action,
            method: 'POST',
            encType: 'application/json',
          })
        }
      >
        {label}
      </Button>
      {fetcher.state !== 'idle' && <FormProgress label="Preparing secure checkout" />}
      <ErrorMessage message={fetcher.data?.error} />
    </>
  );
}

export function ServicePanel({
  planId,
  services,
  documents,
  passport,
}: {
  planId: string;
  services: Awaited<ReturnType<typeof serviceList>> | null;
  documents: DocumentSummary[];
  passport?: string;
}) {
  const action = '/api/plans/' + planId + '/services';
  const preparingQuote = useRegionPending({
    sources: [{ path: action, operation: 'quote' }],
  });
  if (!services) return null;
  return (
    <Panel className="flow">
      <h3>Application services</h3>
      {!services.options.length && !services.orders.length && (
        <p>No paid services are currently available for this application.</p>
      )}
      {services.options.map((option) => (
        <SidePanel
          key={option.id}
          title={names[option.service] + ' · ' + option.currency + ' ' + option.total}
        >
          {option.service === 'review' && (
            <p>
              Opaige checks the selected files for unreadable pages, conflicting names
              and dates, and missing evidence. This is a document check and does not
              determine whether you qualify or will receive a visa.
            </p>
          )}
          <JsonForm
            action={action}
            transform={(fields) => ({
              action: 'quote',
              offer: option.id,
              files: fields.getAll('files'),
              consent: fields.get('consent') === 'on',
              ...Object.fromEntries(
                [
                  'purpose',
                  'from',
                  'name',
                  'nationality',
                  'depart',
                  'returnDate',
                ].flatMap((key) => {
                  const value = fields.get(key);
                  return typeof value === 'string' && value ? [[key, value]] : [];
                }),
              ),
            })}
          >
            {option.service !== 'filing' && (
              <Field label="Documents to share">
                {[...new Map(documents.map((d) => [d.id, d])).values()].map(
                  (doc: any) => (
                    <Checkbox
                      key={doc.id}
                      name="files"
                      value={doc.id}
                      label={doc.name}
                    />
                  ),
                )}
              </Field>
            )}
            {option.service !== 'staff' && (
              <Field label="Travel purpose">
                <Select
                  name="purpose"
                  options={[
                    'tourism',
                    'business',
                    'family',
                    ...(option.service === 'review'
                      ? ['study', 'transit']
                      : ['friends']),
                  ].map((v) => [v, v])}
                />
              </Field>
            )}
            {option.service === 'review' && (
              <>
                <Field label="Applying from">
                  <CountryPicker name="from" />
                </Field>
                <Field label="Departure (optional)">
                  <Input name="depart" type="date" />
                </Field>
                <Field label="Return (optional)">
                  <Input name="returnDate" type="date" />
                </Field>
                <p>Enter both dates to check document validity against your trip.</p>
              </>
            )}
            {option.service === 'filing' && (
              <>
                <Field label="Passport name">
                  <Input name="name" required maxLength={180} />
                </Field>
                <Field label="Nationality">
                  <CountryPicker name="nationality" defaultValue={passport || ''} />
                </Field>
                <Field label="Departure">
                  <Input name="depart" type="date" required />
                </Field>
                <Field label="Return">
                  <Input name="returnDate" type="date" required />
                </Field>
              </>
            )}
            <Checkbox
              name="consent"
              required
              label="I agree to share the selected information with the service provider for this request."
            />
            <Button type="submit">Review quote</Button>
          </JsonForm>
        </SidePanel>
      ))}
      {preparingQuote && (
        <Skeleton label="Preparing your service quote" variant="rows" count={1} />
      )}
      {services.orders.map((order) => (
        <SidePanel
          key={order.id}
          title={names[order.service] + ' · ' + order.state.replaceAll('_', ' ')}
        >
          <h3>{names[order.service]}</h3>
          <p>{order.state.replaceAll('_', ' ')}</p>
          <p>
            {order.price.currency} {order.price.total}, including government charges of{' '}
            {order.price.government}.
          </p>
          {order.reason && <p>{order.reason}</p>}
          {order.service === 'review' && order.result && (
            <section className="flow" aria-label="Document check results">
              <h4>Document check results</h4>
              <p>
                This checks document consistency. The issuing authority decides your
                application.
              </p>
              {typeof order.result.summary === 'string' && (
                <p>{order.result.summary}</p>
              )}
              {order.result.unread?.length > 0 && (
                <>
                  <h4>Pages to replace</h4>
                  <ul>
                    {order.result.unread.map((page, index) => (
                      <li key={index}>
                        {page.file || 'Combined file'}, page{' '}
                        {page.localPage ?? page.page}
                        {page.text ? ': ' + page.text : ''}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {order.result.findings?.map((finding, index) => (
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
              {!order.result.findings?.length && !order.result.unread?.length && (
                <p>
                  No consistency issues were reported in the selected files. This does
                  not confirm eligibility or a complete application.
                </p>
              )}
            </section>
          )}
          {order.action_url && (
            <a
              className="button"
              href={order.action_url}
              target="_blank"
              rel="noreferrer"
            >
              Continue with provider
            </a>
          )}
          {['quoted', 'checkout'].includes(order.state) && (
            <>
              <CheckoutButton
                action={action}
                payload={{ action: 'pay', id: order.id, accepted: true }}
                label="Accept quote and open checkout"
              />
              <JsonForm
                action={action}
                transform={() => ({ action: 'cancel', id: order.id })}
              >
                <Button type="submit" className="text-action">
                  Cancel quote
                </Button>
              </JsonForm>
            </>
          )}
        </SidePanel>
      ))}
    </Panel>
  );
}
