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
import type { ResponseValue } from '@/routes/api/shared/http.ts';
import type { listValidationRequests } from '@/routes/api/validation/functions/index.ts';
import { useState } from 'react';
import { Link } from 'react-router';

type Request = ResponseValue<
  Awaited<ReturnType<typeof listValidationRequests>>
>['requests'][number];

export function RevalidationRequest({ request }: { request: Request }) {
  const [editing, setEditing] = useState(false);
  const labels: Record<string, string> = {
    open: 'Awaiting review',
    reviewing: 'Review in progress',
    resolved: 'Review completed',
    dismissed: 'Request closed',
  };
  return (
    <Panel>
      <LoadingRegion
        label="Updating revalidation request"
        sources={[{ path: '/api/admin/validation/' + request.id }]}
        variant="checklist"
      >
        <ul className="checklist">
          <li key={request.id} className="flow">
            <div className="row between">
              <strong>
                Revalidation · {request.title} · {countryName(request.country)}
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
            <p>
              {request.email || 'Customer email unavailable'} · Reference {request.id}
            </p>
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
                onClick={() => setEditing(true)}
              >
                Update status
              </Button>
            </div>
          </li>
        </ul>
      </LoadingRegion>
      {editing && (
        <Modal title="Update revalidation request" onClose={() => setEditing(false)}>
          <JsonForm
            action={'/api/admin/validation/' + request.id}
            method="PUT"
            onSuccess={() => setEditing(false)}
          >
            <Field label="Status">
              <Select
                name="state"
                defaultValue={request.reviewing ? 'reviewing' : request.state}
                options={Object.entries(labels)}
              />
            </Field>
            <Field label="Reply visible to requester">
              <TextArea
                name="reply"
                defaultValue={request.reply || ''}
                maxLength={600}
              />
            </Field>
            <Field label="Internal staff note">
              <TextArea
                name="note"
                defaultValue={request.staff_note || ''}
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
