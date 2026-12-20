import { formatCurrency } from '@/lib/format.ts';
import { DocumentCheckPreview } from '@/components/document-check-preview.tsx';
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
import { useEffect, useState } from 'react';
import { useFetcher, useRevalidator } from 'react-router';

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
  payload: Record<string, string | number | boolean | null>;
  label: string;
}) {
  const fetcher = useFetcher<{ url?: string; error?: string; pending?: boolean }>();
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
  const [providerConsent, setProviderConsent] = useState(false);
  const revalidator = useRevalidator();
  const confirmingCard = services?.orders.some(
    (order) => order.paymentRoute === 'card' && order.state === 'checkout',
  );
  useEffect(() => {
    if (!confirmingCard || revalidator.state !== 'idle') return;
    const check = window.setTimeout(() => void revalidator.revalidate(), 4_000);
    return () => window.clearTimeout(check);
  }, [confirmingCard, revalidator.state]);
  if (!services) return null;
  const openReview = services.orders.some(
    (order) =>
      order.service === 'staff' &&
      ['quoted', 'checkout', 'paid', 'staff_queue', 'attention'].includes(order.state),
  );
  const options = services.options.filter(
    (option) => option.service !== 'staff' || !openReview,
  );
  const review = options.find((option) => option.service === 'staff');
  if (!options.length && !services.orders.length) return null;
  return (
    <Panel className="flow">
      {review ? <DocumentCheckPreview price={review} /> : <h3>Application services</h3>}
      {review && !documents.length && (
        <p>Add files to your checklist to request a check.</p>
      )}
      {options.map((option) => (
        <SidePanel
          key={option.id}
          title={
            option.service === 'staff'
              ? 'Choose documents to check'
              : names[option.service] +
                ' · ' +
                formatCurrency(option.total, option.currency)
          }
        >
          {option.service === 'staff' && (
            <p>
              After payment, our team will review your selected files. You can keep
              using your application, but you won’t be able to delete it once submitted
              for review.
            </p>
          )}
          {option.service !== 'filing' && !documents.length ? (
            <p>Add files to your application checklist first.</p>
          ) : (
            <JsonForm
              action={action}
              transform={(fields) => ({
                action: 'quote',
                offer: option.id,
                files: fields.getAll('files'),
                consent: fields.get('consent') === 'on',
                providerConsent: fields.get('providerConsent') === 'on',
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
                  {[...new Map(documents.map((d) => [d.id, d])).values()].map((doc) => (
                    <Checkbox
                      key={doc.id}
                      name="files"
                      value={doc.id}
                      label={doc.name}
                    />
                  ))}
                </Field>
              )}
              {option.service === 'staff' && services.providerAvailable && (
                <Checkbox
                  name="providerConsent"
                  checked={providerConsent}
                  onChange={(event) => setProviderConsent(event.target.checked)}
                  label="Optional. Allow our reviewer to share these files and trip details with Opaige for additional checks. Opaige retains its report."
                />
              )}
              {(option.service === 'filing' || providerConsent) && (
                <Field label="Travel purpose">
                  <Select
                    name="purpose"
                    options={[
                      'tourism',
                      'business',
                      'family',
                      ...(option.service === 'staff'
                        ? ['study', 'transit']
                        : ['friends']),
                    ].map((v) => [v, v])}
                  />
                </Field>
              )}
              {option.service === 'staff' && providerConsent && (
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
                label={
                  option.service === 'staff'
                    ? 'I agree to share these documents with VisaCompass staff for review.'
                    : 'I agree to share the selected information with the filing provider.'
                }
              />
              <Button type="submit">Review quote</Button>
            </JsonForm>
          )}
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
          <p>
            {order.state === 'staff_queue'
              ? 'Awaiting human review'
              : order.state.replaceAll('_', ' ')}
          </p>
          <p>
            {formatCurrency(order.price.total, order.price.currency)}
            {order.service === 'filing' &&
              ' including government charges of ' +
                formatCurrency(order.price.government, order.price.currency)}
          </p>
          {order.files.length > 0 && <p>Selected files: {order.files.join(', ')}</p>}
          {order.reason && <p>{order.reason}</p>}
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
            <ServicePayment
              action={action}
              order={order}
              hasBillingCustomer={services.hasBillingCustomer}
            />
          )}
        </SidePanel>
      ))}
    </Panel>
  );
}

function ServicePayment({
  action,
  order,
  hasBillingCustomer,
}: {
  action: string;
  order: Awaited<ReturnType<typeof serviceList>>['orders'][number];
  hasBillingCustomer: boolean;
}) {
  const [save, setSave] = useState(false);
  const checkout = { action: 'pay', id: order.id, accepted: true };
  if (order.paymentRoute === 'card')
    return (
      <CheckoutButton
        action={action}
        payload={{ ...checkout, payment: 'card' }}
        label="Check saved-card payment"
      />
    );
  const choosing = order.state === 'quoted' && !order.paymentRoute;
  return (
    <div className="flow">
      {choosing && ['USD', 'NGN'].includes(order.price.currency) && (
        <Checkbox
          name="savePaymentMethod"
          checked={save}
          onChange={(event) => setSave(event.target.checked)}
          label="Save my card with Bachs for future purchases I approve."
        />
      )}
      {choosing && hasBillingCustomer && (
        <p className="muted">
          Bachs may apply processing fees or convert the payment to your card’s
          currency.
        </p>
      )}
      <div className="row">
        {choosing && hasBillingCustomer && (
          <CheckoutButton
            action={action}
            payload={{ ...checkout, payment: 'card' }}
            label={
              'Pay ' +
              formatCurrency(order.price.total, order.price.currency) +
              ' with saved card'
            }
          />
        )}
        <CheckoutButton
          action={action}
          payload={{
            ...checkout,
            payment:
              save || order.paymentRoute === 'hosted-save' ? 'hosted-save' : 'hosted',
          }}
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
      </div>
    </div>
  );
}
