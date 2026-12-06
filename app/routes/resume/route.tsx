import { Skeleton } from '@/components/skeleton.tsx';
import { Button, ErrorMessage } from '@/components/ui.tsx';
import { useSession } from '@/lib/session.ts';
import { useEffect, useRef } from 'react';
import { Link, useFetcher, useNavigate } from 'react-router';

export default function Resume() {
  const session = useSession();
  const navigate = useNavigate();
  const fetcher = useFetcher<{ id?: string; error?: string }>();
  const started = useRef(false);
  const pending = useRef('');
  const submit = () => {
    const [action, id] = pending.current.split('/');
    fetcher.submit(action === 'prepare' ? { pathwayId: id } : {}, {
      action: action === 'prepare' ? '/api/plans' : '/api/plans/' + id + '/refresh',
      method: 'POST',
      encType: 'application/json',
    });
  };
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!session.user) {
      void navigate('/sign-in', { replace: true });
      return;
    }
    const saved = (sessionStorage.getItem('vc-return') || 'plans').replace(/^\//, '');
    sessionStorage.removeItem('vc-return');
    if (/^(prepare|refresh)\/[a-z0-9-]{3,70}$/.test(saved)) {
      pending.current = saved;
      submit();
    } else void navigate('/' + saved, { replace: true });
  }, [session.user, navigate]);
  useEffect(() => {
    if (!fetcher.data || fetcher.data.error) return;
    void navigate('/plan/' + (fetcher.data.id || pending.current.split('/')[1]), {
      replace: true,
    });
  }, [fetcher.data, navigate]);
  return fetcher.data?.error ? (
    <div className="flow">
      <ErrorMessage message={fetcher.data.error} />
      <div className="row">
        <Button onClick={submit}>Try again</Button>
        <Link className="button button-outline" to="/plans">
          Applications
        </Link>
      </div>
    </div>
  ) : (
    <Skeleton label="Opening your workspace" variant="rows" count={2} />
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';
