import { Empty, PageHead } from '@/components/ui.tsx';
import { cloudflareContext } from '@/lib/context.ts';
import { getUser } from '@/routes/api/auth/helpers/authentication.ts';
import { canOpenPage, staffPages } from '@shared/staff-pages.ts';
import { redirect, type LoaderFunctionArgs } from 'react-router';

export async function loader({ request, context }: LoaderFunctionArgs) {
  const user = await getUser(
    request,
    context.get(cloudflareContext).env,
    new URL(request.url),
  );
  if (user?.role === 'admin') {
    const first = staffPages.find(([key]) => canOpenPage(user, key));
    if (first) return redirect('/admin/' + first[0]);
  }
  return null;
}

export default function AdminHome() {
  return (
    <>
      <PageHead title="Backoffice" />
      <Empty>Your account has no backoffice pages assigned.</Empty>
    </>
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';
