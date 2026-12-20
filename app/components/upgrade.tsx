import { useSession } from '@/lib/session.ts';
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
  pathwayLimitReached = false,
}: {
  error: { error?: string };
  intent: string;
  pathwayLimitReached?: boolean;
}) {
  const { user } = useSession();
  const billing = useFetcher<{
    price: Price;
    limits: { pathwayLimit: number | null; preparationLimit: number };
  }>();
  useEffect(() => {
    if (user) void billing.load('/api/billing/status');
  }, [user?.id]);
  const price = billing.data?.price;
  return (
    <section
      className="upgrade"
      data-trigger={pathwayLimitReached ? 'pathway_limit' : 'application_limit'}
    >
      <header className="upgrade-intro">
        <h1>
          {pathwayLimitReached ? 'Explore more pathways' : 'Start another preparation'}
        </h1>
        <p>{error.error}</p>
      </header>
      <div className="upgrade-plans">
        <section className="upgrade-plan upgrade-paid">
          <h2>Monthly subscription</h2>
          <p className="upgrade-benefits">
            Open more pathways and prepare multiple applications with their own
            checklists and documents.
          </p>
          {!user ? (
            <Link
              to="/sign-in"
              className="button"
              onClick={() => sessionStorage.setItem('vc-return', intent)}
            >
              Sign in to continue
            </Link>
          ) : (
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
                    payload={{ intent, priceId: price.id, redirectToCheckout: true }}
                    label="Subscribe and continue"
                  />
                  <small>Renews monthly until canceled.</small>
                </div>
              ) : (
                <p>Subscriptions will be available when pricing is published.</p>
              )}
            </LoadingRegion>
          )}
        </section>
        {billing.data?.limits && (
          <section className="upgrade-plan">
            <h2>Your free plan</h2>
            <dl>
              <dt>Pathway details</dt>
              <dd>
                {billing.data.limits.pathwayLimit === null
                  ? 'Unlimited'
                  : billing.data.limits.pathwayLimit}
              </dd>
              <dt>Active preparations</dt>
              <dd>{billing.data.limits.preparationLimit}</dd>
            </dl>
          </section>
        )}
      </div>
      <Link className="back" to={pathwayLimitReached ? '/explore' : '/plans'}>
        <Icon name="back" />
        {pathwayLimitReached ? 'Back to Explore' : 'Back to Applications'}
      </Link>
    </section>
  );
}
