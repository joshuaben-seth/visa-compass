import { LoadingRegion } from '@/components/loading-region.tsx';
import { PathwayCardView } from '@/components/pathway-card.tsx';
import { Empty, PageHead, SignInRequired } from '@/components/ui.tsx';
import { listApplications } from '@/routes/api/plans/functions/index.ts';
import { memberResource } from '@/routes/api/shared/resource.ts';
import { type LoaderFunctionArgs, Link, useLoaderData } from 'react-router';

export async function loader(args: LoaderFunctionArgs) {
  return memberResource(args, '/api/plans', listApplications);
}

export default function Applications() {
  const plans = useLoaderData<typeof loader>();
  return (
    <>
      <PageHead
        title="Applications"
        description="Track readiness for each pathway you’re preparing for."
      />
      <LoadingRegion
        label="Updating applications"
        sources={[{ path: '/api/plans', method: 'DELETE' }]}
        variant="cards"
        compact
      >
        {plans === null ? (
          <SignInRequired action="see and manage your applications" />
        ) : plans.length ? (
          <div className="entries">
            {plans.map((plan) => (
              <PathwayCardView
                key={plan.id}
                pathway={plan.snapshot}
                to={'/plan/' + plan.id}
                compact
                action={
                  !plan.published
                    ? 'Removed from directory'
                    : plan.latest > plan.snapshot.revision
                      ? 'Checklist update available'
                      : 'Continue preparing'
                }
              >
                <progress
                  value={plan.complete}
                  max={plan.total || 1}
                  aria-label="Checklist progress"
                />
                <p className="muted">
                  {plan.complete} of {plan.total} steps complete
                </p>
              </PathwayCardView>
            ))}
          </div>
        ) : (
          <Empty>
            Choose a pathway to start a preparation checklist.{' '}
            <Link to="/explore">Explore pathways</Link>
          </Empty>
        )}
      </LoadingRegion>
    </>
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';

export const handle = { screen: 'applications', private: true };
