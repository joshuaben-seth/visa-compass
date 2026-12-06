import { providerDefinitions } from '@shared/visa-providers.ts';
import { Outlet, matchPath, useLocation, useNavigation } from 'react-router';
import { BackofficeNavigation } from './backoffice-navigation.tsx';
import { Skeleton, SkeletonBlock, type SkeletonVariant } from './skeleton.tsx';

type PageKind = SkeletonVariant | 'detail' | 'statistics' | 'providers';

/** Presentation only. URL dispatch remains in app/routes.ts. */
export const loadingLayouts: {
  path: string;
  title?: string;
  variant: PageKind;
  count?: number;
}[] = [
  { path: '/', title: 'Pathways', variant: 'cards' },
  { path: '/explore/*', title: 'Pathways', variant: 'cards' },
  { path: '/quiz', title: 'What would you like to do abroad?', variant: 'fields' },
  { path: '/pathway/:pathwayId', variant: 'detail' },
  { path: '/plans', title: 'Applications', variant: 'cards' },
  { path: '/plan/:planId', variant: 'detail' },
  { path: '/documents', title: 'Documents', variant: 'rows' },
  { path: '/notifications', title: 'Notifications', variant: 'rows' },
  { path: '/updates', title: 'Notifications', variant: 'rows' },
  { path: '/profile/matches', title: 'Your pathway matches', variant: 'fields' },
  { path: '/profile', variant: 'profile' },
  { path: '/account', variant: 'profile' },
  { path: '/billing-return/:orderId', title: 'Confirming payment', variant: 'lines' },
  { path: '/resume', title: 'Opening your workspace', variant: 'rows' },
  { path: '/sign-in', title: 'Sign in', variant: 'fields', count: 1 },
  { path: '/register', title: 'Create your account', variant: 'fields', count: 1 },
  { path: '/recover', title: 'Recover your account', variant: 'fields', count: 1 },
  {
    path: '/invite/:token',
    title: 'Administrator invitation',
    variant: 'fields',
    count: 1,
  },
  { path: '/admin/pathways/new', title: 'Add pathway', variant: 'fields' },
  { path: '/admin/pathways/:pathwayId/edit', title: 'Edit pathway', variant: 'fields' },
  { path: '/admin/pathways', title: 'Pathways', variant: 'rows' },
  { path: '/admin/countries', title: 'Pathways', variant: 'rows' },
  { path: '/admin/users/:userId', title: 'User details', variant: 'profile' },
  { path: '/admin/users', title: 'Registered users', variant: 'table' },
  { path: '/admin/team', title: 'Staff members', variant: 'rows' },
  { path: '/admin/billing', title: 'Monthly prices', variant: 'rows' },
  { path: '/admin/providers', title: 'Visa providers', variant: 'providers' },
  { path: '/admin/research', title: 'AI pathway research', variant: 'fields' },
  { path: '/admin/validation', title: 'Revalidation requests', variant: 'checklist' },
  { path: '/admin/support', title: 'Document reviews', variant: 'rows' },
  { path: '/admin/statistics', title: 'User statistics', variant: 'statistics' },
  { path: '/admin/insights', title: 'Quiz insights', variant: 'statistics' },
  { path: '/admin/actions', title: 'Admin action log', variant: 'table' },
  { path: '/admin', title: 'Backoffice', variant: 'rows' },
  { path: '/backoffice', title: 'Backoffice', variant: 'rows' },
  ...['about', 'terms', 'privacy', 'cookies'].map((page) => ({
    path: '/' + page,
    variant: 'lines' as const,
  })),
];

export function PageSkeleton({ pathname }: { pathname: string }) {
  const layout = loadingLayouts.find((candidate) =>
    matchPath(candidate.path, pathname),
  );
  const title = layout?.title;
  const variant = layout?.variant ?? 'lines';
  return (
    <div className="route-skeleton stack" data-loading-path={pathname}>
      {title ? (
        <header className="page-head">
          <h1>{title}</h1>
        </header>
      ) : (
        <SkeletonBlock shape="title" />
      )}
      {variant === 'providers' ? (
        Object.entries(providerDefinitions).map(([id, provider]) => (
          <section key={id} className="panel flow">
            <h2>{provider.name}</h2>
            <p>{provider.description}</p>
            <Skeleton label={'Loading ' + provider.name + ' settings'} count={3} />
            <div className="row">
              <SkeletonBlock shape="field" width="10rem" />
              <SkeletonBlock shape="field" width="10rem" />
            </div>
          </section>
        ))
      ) : variant === 'detail' ? (
        <div className="layout">
          <section className="panel flow">
            <Skeleton label="Loading checklist" variant="checklist" count={5} />
          </section>
          <aside className="stack">
            <section className="panel flow">
              <Skeleton label="Loading application details" count={4} />
            </section>
            <section className="panel flow">
              <Skeleton label="Loading source details" />
            </section>
          </aside>
        </div>
      ) : variant === 'profile' ? (
        <>
          <Skeleton label="Loading profile" variant="profile" />
          <Skeleton label="Loading profile statistics" variant="stats" count={4} />
          <div className="profile-columns">
            <Skeleton label="Loading applications and history" variant="rows" />
            <Skeleton label="Loading passports and suggestions" variant="rows" />
          </div>
        </>
      ) : variant === 'statistics' ? (
        <>
          <Skeleton label="Loading statistics" variant="stats" count={4} />
          <div className="stat-charts">
            <Skeleton label="Loading activity chart" variant="chart" />
            <Skeleton label="Loading activity chart" variant="chart" />
          </div>
          <Skeleton label="Loading statistics table" variant="table" />
        </>
      ) : (
        <Skeleton
          label={'Loading ' + (title?.toLowerCase() ?? 'page content')}
          variant={variant}
          compact={layout?.path === '/plans'}
          count={layout?.count ?? 3}
        />
      )}
    </div>
  );
}

/** Keep the current route mounted during pending navigation, including its local form state. */
export function LoadingOutlet({ admin = false }: { admin?: boolean }) {
  const navigation = useNavigation();
  const location = useLocation();
  const nextPath = navigation.location?.pathname;
  const withinAdmin =
    location.pathname.startsWith('/admin') && nextPath?.startsWith('/admin');
  const changingPage =
    navigation.state === 'loading' &&
    nextPath &&
    nextPath !== location.pathname &&
    (admin || !withinAdmin);
  return (
    <>
      {changingPage && (
        <>
          {!admin && nextPath.startsWith('/admin') && (
            <BackofficeNavigation pathname={nextPath} />
          )}
          <PageSkeleton pathname={nextPath} />
        </>
      )}
      <div className="route-content" hidden={Boolean(changingPage)}>
        <Outlet />
      </div>
    </>
  );
}
