import { LoadingRegion } from '@/components/loading-region.tsx';
import { FormDialog } from '@/components/form-dialog.tsx';
import { Icon } from '@/components/icon.tsx';
import {
  Button,
  DocumentLink,
  Empty,
  Field,
  PageHead,
  Panel,
  Select,
  SignInRequired,
} from '@/components/ui.tsx';
import { formatSize } from '@/lib/format.ts';
import { useSession } from '@/lib/session.ts';
import { listDocuments } from '@/routes/api/documents/functions/index.ts';
import { memberResource } from '@/routes/api/shared/resource.ts';
import { useState } from 'react';
import { type LoaderFunctionArgs, useLoaderData } from 'react-router';

export async function loader(args: LoaderFunctionArgs) {
  return memberResource(args, '/api/documents', listDocuments);
}

export default function Documents() {
  const documents = useLoaderData<typeof loader>();
  const session = useSession();
  const [editing, setEditing] = useState<{
    mode: 'tag' | 'remove';
    file: NonNullable<typeof documents>[number];
  } | null>(null);
  return (
    <>
      <PageHead
        title="Documents"
        description="Your saved files. Tag a file to use it automatically on matching checklist steps."
      />
      <LoadingRegion
        label="Updating documents"
        sources={[{ path: '/api/documents' }]}
        variant="rows"
      >
        {documents === null ? (
          <SignInRequired action="access your documents" />
        ) : !documents.length ? (
          <Empty>Add a file to a document step in one of your applications.</Empty>
        ) : (
          <Panel>
            <ul className="files">
              {documents.map((file) => (
                <li key={file.id} className="vault-row">
                  <div className="vault-item">
                    <div>
                      <DocumentLink file={file} />
                      <small>{formatSize(file.size)}</small>
                    </div>
                    <span className="vault-tag">
                      {session.documentTags?.[file.tag || ''] || 'No tag'}
                    </span>
                  </div>
                  <div className="vault-actions">
                    <Button
                      className="icon-button"
                      aria-label={'Edit tag for ' + file.name}
                      onClick={() => setEditing({ mode: 'tag', file })}
                    >
                      <Icon name="edit" />
                    </Button>
                    <Button
                      className="icon-button"
                      aria-label={'Remove ' + file.name}
                      onClick={() => setEditing({ mode: 'remove', file })}
                    >
                      <Icon name="trash" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </Panel>
        )}
      </LoadingRegion>
      {editing && (
        <FormDialog
          title={editing.mode === 'tag' ? 'Edit document type' : 'Remove document'}
          action={'/api/documents/' + editing.file.id}
          method={editing.mode === 'tag' ? 'PATCH' : 'DELETE'}
          onClose={() => setEditing(null)}
          danger={editing.mode === 'remove'}
          submitLabel={editing.mode === 'tag' ? 'Save tag' : 'Remove file'}
        >
          {editing.mode === 'tag' ? (
            <Field label="Document type">
              <Select
                name="tag"
                defaultValue={editing.file.tag || ''}
                options={[
                  ['', 'No tag'],
                  ...Object.entries(session.documentTags || {}),
                ]}
              />
            </Field>
          ) : (
            <p>Remove {editing.file.name} from your documents and application steps?</p>
          )}
        </FormDialog>
      )}
    </>
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';

export const handle = { screen: 'documents', private: true };
