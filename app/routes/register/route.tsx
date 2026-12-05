import { redirect, type LoaderFunctionArgs } from 'react-router';

export function loader({ request }: LoaderFunctionArgs) {
  return redirect('/sign-in' + new URL(request.url).search);
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';
