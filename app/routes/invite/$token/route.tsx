import { PendingForm as Form } from '@/components/ui.tsx';
import { Button, ErrorMessage, PageHead, Panel } from '@/components/ui.tsx';
import { useSession } from '@/lib/session.ts';
import { acceptAdministratorInvitation } from '@/routes/api/auth/functions/index.ts';
import { apiRequest } from '@/routes/api/shared/resource.ts';
import {
  data,
  Link,
  redirect,
  useActionData,
  type ActionFunctionArgs,
} from 'react-router';

export async function action(args: ActionFunctionArgs) {
  const response = await apiRequest(
    args,
    '/api/auth/invitation',
    acceptAdministratorInvitation,
    'POST',
    { token: args.params.token },
  );
  return response.ok
    ? redirect('/admin', { headers: response.headers })
    : data(await response.json(), { status: response.status });
}

export default function Invitation() {
  const session = useSession();
  const error = useActionData() as any;
  return (
    <>
      <PageHead title="Staff invitation" />
      <Panel>
        {session.user ? (
          <Form method="post">
            <Button type="submit">Accept invitation</Button>
          </Form>
        ) : (
          <p>
            Sign in with the invited email address, then return to this link.{' '}
            <Link to="/sign-in">Sign in</Link>
          </p>
        )}
        <ErrorMessage message={error?.error} />
      </Panel>
    </>
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';
