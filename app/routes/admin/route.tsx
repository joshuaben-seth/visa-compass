import { useSession } from '@/lib/session.ts';
import { SignIn } from '@/routes/sign-in/route.tsx';
import { canOpenPage, staffPages } from '@shared/staff-pages.ts';
import { useEffect, useRef } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';

export default function AdminLayout() {
  const session = useSession();
  const location = useLocation();
  const editing = /\/(new|edit)$/.test(location.pathname);
  const tabs = useRef<HTMLElement>(null);
  useEffect(() => {
    const bar = tabs.current;
    const active = bar?.querySelector<HTMLElement>('[aria-current="page"]');
    if (bar && active)
      bar.scrollLeft = active.offsetLeft - bar.clientWidth / 2 + active.offsetWidth / 2;
  }, [location.pathname]);
  if (session.user?.role !== 'admin') return <SignIn staff />;
  return (
    <>
      {!editing && (
        <nav ref={tabs} className="admin-tabs" aria-label="Backoffice sections">
          {staffPages
            .filter(([key]) => canOpenPage(session.user, key))
            .map(([key, label]) => (
              <NavLink key={key} to={'/admin/' + key}>
                {label}
              </NavLink>
            ))}
          {canOpenPage(session.user, 'providers') && (
            <NavLink to="/admin/catalogue-runs">Catalogue runs</NavLink>
          )}
        </nav>
      )}
      <Outlet />
    </>
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';

export const handle = { private: true };
