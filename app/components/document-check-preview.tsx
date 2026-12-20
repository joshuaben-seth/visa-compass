import { formatCurrency } from '@/lib/format.ts';
import { SidePanel } from './side-panel.tsx';

export function DocumentCheckPreview({
  price,
}: {
  price: { currency: string; total: string; recheck?: string; repeat?: boolean };
}) {
  return (
    <>
      <h3>Check your documents before you submit</h3>
      <p>
        A VisaCompass reviewer reads your selected documents and leaves feedback on your
        checklist. They can flag conflicting names, dates and hard-to-read pages.
      </p>
      <p>
        <strong>{formatCurrency(price.total, price.currency)}</strong>{' '}
        {price.repeat ? 'for a repeat check.' : 'per check.'}{' '}
        {price.recheck && (
          <>
            Repeat checks on this application cost{' '}
            {formatCurrency(price.recheck, price.currency)} each.{' '}
          </>
        )}
        No subscription required.
      </p>
      <SidePanel title="View a sample report">
        <div className="flow">
          <p className="muted">Fictional example for a UK family visit</p>
          <h3>Return dates differ</h3>
          <dl className="visa-facts">
            <div>
              <dt>Invitation letter, page 1</dt>
              <dd>Return on 14 September</dd>
            </div>
            <div>
              <dt>Trip itinerary, page 2</dt>
              <dd>Return on 21 September</dd>
            </div>
          </dl>
          <p>
            Confirm your return date with your host. Correct the outdated document
            before submitting your application.
          </p>
          <p className="muted">
            A consistency check can miss errors. It does not predict a visa decision.
          </p>
        </div>
      </SidePanel>
      <small>
        You choose which files to share. A reviewer can use an external check only with
        your permission.
      </small>
    </>
  );
}
