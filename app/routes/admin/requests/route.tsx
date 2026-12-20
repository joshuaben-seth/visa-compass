import { Field, Input, Panel, Select } from '@/components/ui.tsx';
import { cloudflareContext } from '@/lib/context.ts';
import { getUser } from '@/routes/api/auth/helpers/authentication.ts';
import { memberResource } from '@/routes/api/shared/resource.ts';
import { getSupportDesk } from '@/routes/api/support/functions/index.ts';
import { listValidationRequests } from '@/routes/api/validation/functions/index.ts';
import { canOpenPage } from '@shared/staff-pages.ts';
import { useState } from 'react';
import {
  data,
  type LoaderFunctionArgs,
  useLoaderData,
  useSearchParams,
} from 'react-router';
import { RevalidationRequest } from './components/revalidation-request.tsx';
import { DocumentReview, ProcessingEnquiry } from './components/support-requests.tsx';

export async function loader(args: LoaderFunctionArgs) {
  const { env } = args.context.get(cloudflareContext);
  const user = await getUser(args.request, env, args.url);
  if (!user || user.role !== 'admin') return null;
  const validationAllowed = canOpenPage(user, 'validation');
  const supportAllowed = canOpenPage(user, 'support');
  if (!validationAllowed && !supportAllowed)
    throw data('You do not have access to customer requests.', { status: 403 });
  const [validation, support] = await Promise.all([
    validationAllowed
      ? memberResource(args, '/api/admin/validation', listValidationRequests)
      : null,
    supportAllowed ? memberResource(args, '/api/admin/support', getSupportDesk) : null,
  ]);
  return { validation, support };
}

const labels = {
  validation: 'Pathway revalidation',
  review: 'Document reviews',
  enquiry: 'Processing enquiries',
};

export default function Requests() {
  const result = useLoaderData<typeof loader>();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  if (!result) return null;
  const { validation, support } = result;
  const options = Object.entries(labels).filter(([key]) =>
    key === 'validation' ? validation : support,
  );
  const type = params.get('type') || '';
  const query = search.toLowerCase().trim();
  const records = [
    ...(validation?.requests.map((request) => ({
      type: 'validation',
      needsReply: request.state === 'open',
      id: request.id,
      searchable: [request.email, request.id, request.title, request.reason],
      created: request.created_at,
      content: <RevalidationRequest request={request} />,
    })) ?? []),
    ...(support?.reviews.map((review) => ({
      type: 'review',
      needsReply: ['queued', 'legacy_payment'].includes(review.state),
      id: review.id,
      searchable: [review.email, review.id, review.plan_id, review.title],
      created: review.created_at,
      content: <DocumentReview review={review} />,
    })) ?? []),
    ...(support?.enquiries.map((enquiry) => ({
      type: 'enquiry',
      needsReply: !enquiry.reply,
      id: enquiry.plan_id,
      searchable: [enquiry.email, enquiry.plan_id, enquiry.title, enquiry.message],
      created: enquiry.created_at,
      content: <ProcessingEnquiry enquiry={enquiry} />,
    })) ?? []),
  ]
    .filter(
      (record) =>
        (!type || !options.some(([key]) => key === type) || record.type === type) &&
        record.searchable.some((value) => value?.toLowerCase().includes(query)),
    )
    .sort(
      (first, second) =>
        Number(second.needsReply) - Number(first.needsReply) ||
        second.created.localeCompare(first.created),
    );
  return (
    <div className="stack">
      <Panel className="flow">
        <h1>Requests</h1>
        {support && <p>{support.usage?.total ?? 0} staff reviews this month</p>}
        <div className="fields">
          <Field label="Request type">
            <Select
              name="type"
              value={options.some(([key]) => key === type) ? type : ''}
              options={[['', 'All request types'], ...options] as [string, string][]}
              onChange={(value: string) =>
                setParams(value ? { type: value } : {}, { replace: true })
              }
            />
          </Field>
          <Field label="Search requests">
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Email, reference or pathway"
            />
          </Field>
        </div>
      </Panel>
      {records.length ? (
        records.map((record) => (
          <div key={record.type + '-' + record.id}>{record.content}</div>
        ))
      ) : (
        <p>No matching requests.</p>
      )}
    </div>
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';
