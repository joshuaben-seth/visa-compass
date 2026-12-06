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
  return (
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
  );
}
