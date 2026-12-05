import {
  Button,
  Empty,
  JsonForm,
  PageHead,
  Panel,
  SignInRequired,
} from '@/components/ui.tsx';
import { formatDate } from '@/lib/format.ts';
import { listMyReviews } from '@/routes/api/reviews/functions/index.ts';
import { memberResource } from '@/routes/api/shared/resource.ts';
import { listPathwayUpdates } from '@/routes/api/updates/functions/index.ts';
import { type LoaderFunctionArgs, Link, useLoaderData } from 'react-router';

export async function loader(args: LoaderFunctionArgs) {
  const updates = await memberResource(args, '/api/updates', listPathwayUpdates);
  return updates === null
    ? null
    : {
        updates,
        reviews: (await memberResource(args, '/api/my-reviews', listMyReviews)) ?? [],
      };
}

export default function Notifications() {
  const result = useLoaderData<typeof loader>();
  return (
    <>
      <PageHead
        title="Notifications"
        description="Review outcomes and changes to your saved pathways."
      />
      {!result ? (
        <SignInRequired action="see updates for your saved pathways" />
      ) : (
        <div className="stack">
          {result.reviews.length > 0 && (
            <Panel>
              <h2>Your revalidation requests</h2>
              <ul className="files">
                {result.reviews.map((review) => (
                  <li key={review.id} className="flow">
                    <div className="row between">
                      <strong>{review.title}</strong>
                      <span className="badge">
                        {
                          (
                            {
                              open: 'Awaiting review',
                              reviewing: 'Review in progress',
                              resolved: 'Review completed',
                              dismissed: 'Request closed',
                            } as Record<string, string>
                          )[review.state]
                        }
                      </span>
                    </div>
                    <small>
                      {['open', 'reviewing'].includes(review.state)
                        ? 'Requested'
                        : 'Closed'}{' '}
                      {formatDate(review.closed_at || review.created_at)}
                    </small>
                    {review.reply && <p translate="no">{review.reply}</p>}
                    <div className="row">
                      <Link to={'/pathway/' + review.pathway_id}>View pathway</Link>
                      {!['open', 'reviewing'].includes(review.state) &&
                        !review.seen && (
                          <JsonForm action={'/api/my-reviews/' + review.id + '/seen'}>
                            <Button type="submit" className="text-action">
                              Mark as read
                            </Button>
                          </JsonForm>
                        )}
                    </div>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          {result.updates.map((update) => (
            <Panel key={update.id} className="flow">
              <div className="row between">
                <h3>{update.title}</h3>
                {!update.seen && <span className="badge">Unread</span>}
              </div>
              <p className="muted">{formatDate(update.created_at)}</p>
              <p>{update.note}</p>
              <Link className="button button-outline" to={'/plan/' + update.plan_id}>
                Continue preparing
              </Link>
              {!update.seen && (
                <JsonForm action={'/api/updates/' + update.id + '/seen'}>
                  <Button type="submit">Mark as read</Button>
                </JsonForm>
              )}
            </Panel>
          ))}
          {!result.reviews.length && !result.updates.length && (
            <Empty>
              Your review results and saved pathway updates appear here.
              <Link className="button button-outline" to="/">
                Explore pathways
              </Link>
            </Empty>
          )}
        </div>
      )}
    </>
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';

export const handle = { screen: 'notifications', private: true };
