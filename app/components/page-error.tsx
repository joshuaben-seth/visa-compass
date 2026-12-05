import { Link, isRouteErrorResponse, useRouteError } from 'react-router';
import { PageHead, Panel } from './ui.tsx';

export function PageError() {
  const error = useRouteError();
  const message = isRouteErrorResponse(error)
    ? String(error.data)
    : error instanceof Error
      ? error.message
      : 'Please try again.';
  return (
    <>
      <PageHead title="Unable to open this page" />
      <Panel>
        <p role="alert">{message}</p>
        <Link className="button" to="/">
          Explore pathways
        </Link>
      </Panel>
    </>
  );
}
