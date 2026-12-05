import { signOut } from '@/routes/api/auth/functions/index.ts';
import { apiRequest } from '@/routes/api/shared/resource.ts';
import { redirect, type ActionFunctionArgs } from 'react-router';

export async function action(args: ActionFunctionArgs) {
  const response = await apiRequest(args, '/api/auth/sign-out', signOut, 'POST', {});
  return redirect('/', { headers: response.headers });
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';
