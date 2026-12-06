import { formatCurrency } from '@/lib/format.ts';
import { LoadingRegion } from './loading-region.tsx';
import type { quote } from '@/routes/api/billing/helpers/subscriptions.ts';
import { CheckoutButton } from '@/routes/plan/$planId/components/services.tsx';
import { useEffect } from 'react';
import { Link, useFetcher } from 'react-router';
import { Icon } from './icon.tsx';

type Price = Awaited<ReturnType<typeof quote>>;
export function Upgrade({
  error,
  intent,
}: {
  error: { error?: string; title?: string; nextView?: number };
  intent: string;
}) {
  const billing = useFetcher<{ price: Price }>();
  useEffect(() => {
    void billing.load('/api/billing/status');
  }, []);
  const reading = intent.startsWith('pathway/');
  const price = billing.data?.price;
  const next = error.nextView
    ? new Intl.DateTimeFormat(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      }).format(new Date(error.nextView))
    : '';
  return (
    <section
      className="upgrade"
      data-trigger={
        reading
          ? 'pathway_limit'
          : intent.startsWith('prepare/')
            ? 'application_limit'
            : 'refresh_limit'
      }
    >
      <header className="upgrade-intro">
        <h1>
          {reading
            ? 'Want to explore another pathway?'
            : intent.startsWith('prepare/')
              ? 'Starting another application?'
              : 'Ready for the next step?'}
        </h1>
        <p>
          {next
            ? 'You’ve used your three free views for now. ' +
              (price
                ? 'You can read about ' +
                  (error.title || 'this pathway') +
                  ' with a subscription now, or come back for your next free view on '
                : 'Your next free view is ready on ') +
              next +
              '.'
            : error.error}
        </p>
      </header>
      <div className="upgrade-plans">
        <section className="upgrade-plan upgrade-paid">
          <h2>Monthly subscription</h2>
          <p className="upgrade-benefits">
            Explore unlimited pathways and prepare multiple applications, each with its
            own checklist and documents.
          </p>
          <LoadingRegion
            label="Loading subscription price"
            variant="lines"
            count={2}
            busy={billing.state !== 'idle' || billing.data === undefined}
          >
            {price ? (
              <div className="upgrade-checkout">
                <p>
                  <strong>{formatCurrency(price.amount, price.currency)}</strong> /
                  month
                </p>
                <CheckoutButton
                  action="/api/billing/checkout"
                  payload={{ intent, priceId: price.id }}
                  label="Subscribe and continue"
                />
                <small>Renews monthly until canceled.</small>
              </div>
            ) : (
              <p>Subscriptions will be available when pricing is published.</p>
            )}
          </LoadingRegion>
        </section>
        <section className="upgrade-plan">
          <h2>Your free plan</h2>
          <dl>
            <dt>Pathway details</dt>
            <dd>Open 3 different pathways every 24 hours.</dd>
            <dt>Applications</dt>
            <dd>Work on 1 application at a time.</dd>
          </dl>
          {next && (
            <p className="upgrade-reset">
              Next free view <strong>{next}</strong>
            </p>
          )}
        </section>
      </div>
      <Link className="back" to={reading ? '/' : '/plans'}>
        <Icon name="back" />
        {reading ? 'Back to pathways' : 'Back to Applications'}
      </Link>
    </section>
  );
}
