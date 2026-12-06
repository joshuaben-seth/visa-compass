import { BackofficeNavigation } from '@/components/backoffice-navigation.tsx';
import { LoadingOutlet } from '@/components/route-loading.tsx';
import { useSession } from '@/lib/session.ts';
import { SignIn } from '@/routes/sign-in/route.tsx';
import { useLocation } from 'react-router';

export default function AdminLayout() {
  const session = useSession();
  const location = useLocation();
  if (session.user?.role !== 'admin') return <SignIn staff />;
  return (
    <>
      <BackofficeNavigation pathname={location.pathname} />
      <LoadingOutlet admin />
    </>
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';

export const handle = { private: true };
