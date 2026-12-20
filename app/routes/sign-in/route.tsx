import { PendingForm as Form } from '@/components/ui.tsx';
import {
  Button,
  ErrorMessage,
  Field,
  Input,
  PageHead,
  Panel,
} from '@/components/ui.tsx';
import { useSession } from '@/lib/session.ts';
import {
  startEmailSignIn,
  verifyEmailCode,
} from '@/routes/api/auth/functions/index.ts';
import { apiRequest } from '@/routes/api/shared/resource.ts';
import { useEffect } from 'react';
import {
  data,
  Link,
  redirect,
  useActionData,
  useLocation,
  useNavigation,
  type ActionFunctionArgs,
} from 'react-router';

export async function action(args: ActionFunctionArgs) {
  const form = await args.request.formData();
  const verify = form.get('intent') === 'verify';
  const response = await apiRequest(
    args,
    verify ? '/api/auth/email/verify' : '/api/auth/email/start',
    verify ? verifyEmailCode : startEmailSignIn,
    'POST',
    verify ? { code: form.get('code') } : { email: form.get('email') },
  );
  const result = (await response.json()) as any;
  if (response.ok && verify) return redirect('/resume', { headers: response.headers });
  return data(
    { ...result, stage: verify || response.ok ? 'verify' : 'email' },
    { status: response.status, headers: response.headers },
  );
}

export function SignIn({ staff = false, title }: { staff?: boolean; title?: string }) {
  const session = useSession();
  const location = useLocation();
  useEffect(() => {
    if (!session.user && location.pathname !== '/sign-in')
      sessionStorage.setItem('vc-return', location.pathname + location.search);
  }, [session.user, location.pathname, location.search]);
  const result = useActionData<typeof action>() as any;
  const navigation = useNavigation();
  const authStatus = new URLSearchParams(location.search).get('auth');
  if (session.user)
    return (
      <Panel>
        <p>You are signed in as {session.user.email}.</p>
        <Link className="button" to="/profile">
          Open your profile
        </Link>
      </Panel>
    );
  return (
    <div className="sign-in">
      <PageHead
        title={title ?? (staff ? 'Backoffice sign-in' : 'Sign in')}
        description={
          staff
            ? 'Use your authorized staff email.'
            : 'Sign in to save your progress and prepare applications.'
        }
      />
      <Panel>
        <div className="flow">
          {authStatus === 'email-required' && (
            <ErrorMessage message="Use an email code to verify this address and sign in." />
          )}
          {session.email && (
            <Form id="email-start" method="post" action="/sign-in" className="flow">
              {result?.stage === 'verify' ? (
                <>
                  <input type="hidden" name="intent" value="verify" />
                  <Field label="Six-digit code">
                    <Input
                      name="code"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      required
                    />
                  </Field>
                  <Button type="submit" disabled={navigation.state !== 'idle'}>
                    Verify email
                  </Button>
                </>
              ) : (
                <>
                  <Field label="Email address">
                    <Input
                      name="email"
                      type="email"
                      autoComplete="email"
                      maxLength={254}
                      required
                    />
                  </Field>
                  <Button type="submit" disabled={navigation.state !== 'idle'}>
                    Continue with email
                  </Button>
                </>
              )}
              <ErrorMessage message={result?.error} />
            </Form>
          )}
          {!session.email && !session.google && (
            <p>Sign-in is currently unavailable.</p>
          )}
          {session.email && session.google && <div className="sign-in-divider">or</div>}
          {session.google && (
            <a className="google-sign-in" href="/api/auth/google">
              <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.6c3.9-3.6 6.1-8.8 6.1-15z"
                />
                <path
                  fill="#34A853"
                  d="M24 44c5.5 0 10.1-1.8 13.5-4.9l-6.6-5.1c-1.8 1.2-4.1 1.9-6.9 1.9-5.3 0-9.8-3.6-11.4-8.4H5.8v5.3A20 20 0 0 0 24 44z"
                />
                <path
                  fill="#FBBC05"
                  d="M12.6 27.5a12 12 0 0 1 0-7.1v-5.2H5.8a20 20 0 0 0 0 17.6z"
                />
                <path
                  fill="#EA4335"
                  d="M24 12c3 0 5.6 1 7.6 3l5.7-5.7A19 19 0 0 0 24 4 20 20 0 0 0 5.8 15.2l6.8 5.2C14.2 15.6 18.7 12 24 12z"
                />
              </svg>
              <span>Sign in with Google</span>
            </a>
          )}
          {session.legacy && <Link to="/recover">Recover an existing account</Link>}
        </div>
      </Panel>
    </div>
  );
}

export default SignIn;

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';

export const handle = { screen: 'sign_in', private: false };
