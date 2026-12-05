import { Empty, PageHead } from '@/components/ui.tsx';
import { Link } from 'react-router';

export function loader() {
  throw new Response('Page not found', { status: 404 });
}

export function ErrorBoundary() {
  return (
    <>
      <PageHead title="Page unavailable" />
      <Empty>
        <Link to="/">Explore pathways</Link>
      </Empty>
    </>
  );
}
