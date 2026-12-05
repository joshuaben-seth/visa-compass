import { LoadingRegion } from '@/components/loading-region.tsx';
import { countryName } from '@/components/countries.ts';
import {
  Button,
  Field,
  JsonForm,
  Modal,
  Panel,
  Select,
  TextArea,
} from '@/components/ui.tsx';
import { memberResource } from '@/routes/api/shared/resource.ts';
import { listValidationRequests } from '@/routes/api/validation/functions/index.ts';
import { useState } from 'react';
import { Link, type LoaderFunctionArgs, useLoaderData } from 'react-router';

export async function loader(args: LoaderFunctionArgs) {
  return memberResource(args, '/api/admin/validation', listValidationRequests);
}

export default function Validation() {
  const result = useLoaderData<typeof loader>();
  const requests = result?.requests ?? [];
  const [editing, setEditing] = useState<(typeof requests)[number] | null>(null);
  const labels: Record<string, string> = {
    open: 'Awaiting review',
    reviewing: 'Review in progress',
    resolved: 'Review completed',
    dismissed: 'Request closed',
  };
  return (
    <Panel>
      <h3>Revalidation requests</h3>
      <LoadingRegion
        label="Updating revalidation requests"
        sources={[{ path: '/api/admin/validation' }]}
        variant="checklist"
      >
        {requests.length ? (
          <ul className="checklist">
            {requests.map((request) => (
              <li key={request.id} className="flow">
                <div className="row between">
                  <strong>
                    {request.title} · {countryName(request.country)}
                  </strong>
                  <span className="badge">
                    {
                      labels[
                        request.reviewing && request.state === 'open'
                          ? 'reviewing'
                          : request.state
                      ]
                    }
                  </span>
                </div>
                <div className="muted">
                  {new Intl.DateTimeFormat(undefined, {
                    dateStyle: 'medium',
                    timeZone: 'UTC',
                  }).format(new Date(request.created_at))}
                </div>
                <p>{request.reason || 'No reason provided.'}</p>
                {request.staff_note && (
                  <p className="muted">Staff note: {request.staff_note}</p>
                )}
                <div className="row">
                  <Link className="source" to={'/pathway/' + request.pathway_id}>
                    Open public pathway
                  </Link>
                  <Button
                    className="button button-outline"
                    onClick={() => setEditing(request)}
                  >
                    Update status
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p>No requests yet.</p>
        )}
      </LoadingRegion>
      {editing && (
        <Modal title="Update revalidation request" onClose={() => setEditing(null)}>
          <JsonForm
            action={'/api/admin/validation/' + editing.id}
            method="PUT"
            onSuccess={() => setEditing(null)}
          >
            <Field label="Status">
              <Select
                name="state"
                defaultValue={editing.reviewing ? 'reviewing' : editing.state}
                options={Object.entries(labels)}
              />
            </Field>
            <Field label="Reply visible to requester">
              <TextArea
                name="reply"
                defaultValue={editing.reply || ''}
                maxLength={600}
              />
            </Field>
            <Field label="Internal staff note">
              <TextArea
                name="note"
                defaultValue={editing.staff_note || ''}
                maxLength={600}
              />
            </Field>
            <Button type="submit">Save status</Button>
          </JsonForm>
        </Modal>
      )}
    </Panel>
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';
