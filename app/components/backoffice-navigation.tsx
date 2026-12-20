import { useSession } from '@/lib/session.ts';
import { canOpenPage, staffPages } from '@shared/staff-pages.ts';
import { useEffect, useRef } from 'react';
import { NavLink } from 'react-router';

export function BackofficeNavigation({ pathname }: { pathname: string }) {
  const session = useSession();
  const tabs = useRef<HTMLElement>(null);
  useEffect(() => {
    const bar = tabs.current;
    const active = bar?.querySelector<HTMLElement>('[aria-current="page"]');
    if (bar && active)
      bar.scrollLeft = active.offsetLeft - bar.clientWidth / 2 + active.offsetWidth / 2;
  }, [pathname]);
  if (/\/(new|edit)$/.test(pathname) || session.user?.role !== 'admin') return null;
  const requestsKey = canOpenPage(session.user, 'validation')
    ? 'validation'
    : 'support';
  const links = staffPages.filter(([key]) => canOpenPage(session.user, key));
  return (
    <nav ref={tabs} className="admin-tabs" aria-label="Backoffice sections">
      {links.map(([key, label]) => {
        if (key === 'support' || key === 'validation')
          return key === requestsKey ? (
            <NavLink key={key} to="/admin/requests">
              Requests
            </NavLink>
          ) : null;
        if (key === 'billing')
          return (
            <NavLink key={key} to="/admin/pricing">
              Pricing
            </NavLink>
          );
        return (
          <NavLink
            key={key}
            to={'/admin/' + key}
            aria-current={
              (key === 'pathways' && pathname === '/admin/countries') ||
              (key === 'providers' && pathname.startsWith('/admin/catalogue-runs'))
                ? 'page'
                : undefined
            }
          >
            {key === 'providers' ? 'Visa providers' : label}
          </NavLink>
        );
      })}
      {!canOpenPage(session.user, 'billing') &&
        (canOpenPage(session.user, 'filing-pricing') ||
          canOpenPage(session.user, 'review-pricing')) && (
          <NavLink to="/admin/pricing">Pricing</NavLink>
        )}
    </nav>
  );
}
