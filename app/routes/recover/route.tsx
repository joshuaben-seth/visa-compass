import { PendingForm as Form } from '@/components/ui.tsx';
import {
  Button,
  ErrorMessage,
  Field,
  Input,
  PageHead,
  Panel,
} from '@/components/ui.tsx';
import {
  getAccountRecoveryOptions,
  verifyAccountRecovery,
} from '@/routes/api/auth/functions/index.ts';
import { apiRequest } from '@/routes/api/shared/resource.ts';
import { useEffect, useRef, useState } from 'react';
import {
  data,
  redirect,
  useActionData,
  useSubmit,
  type ActionFunctionArgs,
} from 'react-router';

export async function action(args: ActionFunctionArgs) {
  const form = await args.request.formData();
  const verify = form.get('assertion');
  const response = await apiRequest(
    args,
    verify ? '/api/auth/legacy/verify' : '/api/auth/legacy/options',
    verify ? verifyAccountRecovery : getAccountRecoveryOptions,
    'POST',
    verify ? JSON.parse(String(verify)) : { handle: form.get('handle') },
  );
  if (response.ok && verify) return redirect('/sign-in', { headers: response.headers });
  return data(await response.json(), {
    status: response.status,
    headers: response.headers,
  });
}

export default function Recovery() {
  const options = useActionData<typeof action>() as any;
  const [error, setError] = useState('');
  const submit = useSubmit();
  const attempted = useRef('');
  useEffect(() => {
    if (
      !options ||
      options.error ||
      !options.challenge ||
      attempted.current === options.challenge
    )
      return;
    attempted.current = options.challenge;
    const verify = async () => {
      const { startAuthentication } = await import('@simplewebauthn/browser');
      const assertion = await startAuthentication({ optionsJSON: options });
      await submit({ assertion: JSON.stringify(assertion) }, { method: 'POST' });
    };
    void verify().catch((failure) =>
      setError(
        failure instanceof Error
          ? failure.message
          : 'The credential could not be verified.',
      ),
    );
  }, [options, submit]);
  return (
    <>
      <PageHead title="Recover an existing account" />
      <Panel>
        <Form method="post" className="flow">
          <Field label="Previous username">
            <Input name="handle" required />
          </Field>
          <Button type="submit">Verify existing account</Button>
        </Form>
        <ErrorMessage message={options?.error || error} />
      </Panel>
    </>
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';
