import { LoadingImage } from '@/components/loading-image.tsx';
import { LoadingRegion } from '@/components/loading-region.tsx';
import { countryName } from '@/components/countries.ts';
import { Icon } from '@/components/icon.tsx';
import { Panel } from '@/components/ui.tsx';
import { formatDate } from '@/lib/format.ts';
import { Records } from '@/routes/admin/components/tables.tsx';
import { memberResource } from '@/routes/api/shared/resource.ts';
import { getUserDetails, getUserHistory } from '@/routes/api/users/functions/index.ts';
import { staffPages } from '@shared/staff-pages.ts';
import {
  type LoaderFunctionArgs,
  Link,
  useLoaderData,
  useSearchParams,
} from 'react-router';

export async function loader(args: LoaderFunctionArgs) {
  const url = args.url;
  const id = args.params.userId;
  const section = url.searchParams.get('section') ?? undefined;
  const path =
    '/api/admin/users/' +
    id +
    (section ? '/' + section : '') +
    '?page=' +
    (url.searchParams.get('historyPage') || '1');
  return memberResource(
    { ...args, params: { ...args.params, section } },
    path,
    section ? getUserHistory : getUserDetails,
  );
}

export default function UserDetails() {
  const result = useLoaderData<typeof loader>();
  const [params] = useSearchParams();
  if (!result) return null;
  const user = result.identity;
  const section = params.get('section') || '';
  const sections = [
    ['', 'Overview'],
    ['applications', 'Applications'],
    ['documents', 'Documents'],
    ['activity', 'Pathway history'],
    ['billing', 'Billing'],
    ['support', 'Support'],
    ['notices', 'Policy acceptances'],
  ];
  const account = [
    ['Account ID', user.id],
    ['Email', user.email || 'No linked email'],
    ['Registered', formatDate(user.created_at, true)],
    ['Role', user.role],
    [
      'Linked sign-in methods',
      [user.email && 'Email code', user.google && 'Google', user.handle && 'Passkey']
        .filter(Boolean)
        .join(', '),
    ],
    ...(user.handle ? [['Passkey username', user.handle]] : []),
    ...(user.role !== 'Member'
      ? [
          [
            'Backoffice pages',
            staffPages
              .filter(([key]) => user.pages.includes(key))
              .map(([, label]) => label)
              .join(', ') || 'None',
          ],
        ]
      : []),
    [
      'Passport countries',
      user.passports.map(countryName).join(', ') || 'None recorded',
    ],
    ['Subscription', user.paid ? 'Paid' : 'Free'],
    ['Applications', user.applications],
    ['Selected free application', user.free_plan || 'None selected'],
    ['Saved documents', user.files],
    ['Last pathway viewed', formatDate(user.last_viewed, true) || 'No recorded views'],
  ];
  const historyLink = (page: number) => {
    const next = new URLSearchParams(params);
    next.set('historyPage', String(page));
    return '?' + next;
  };
  return (
    <Panel className="flow">
      <Link className="back" to="/admin/users">
        <Icon name="back" />
        Back to registered users
      </Link>
      <header className="row">
        {user.photo && (
          <LoadingImage
            key={user.id}
            thumbnail
            className="member-portrait"
            src={'/api/admin/users/' + user.id + '/photo'}
            alt=""
          />
        )}
        <div>
          <h1>{user.name || user.email || user.id}</h1>
          <p className="muted">{user.email || 'No linked email'}</p>
        </div>
      </header>
      <nav className="admin-tabs" aria-label="User profile sections">
        {sections.map(([key, label]) => (
          <Link
            key={key}
            to={'?' + new URLSearchParams(key ? { section: key } : {})}
            aria-current={key === section ? 'page' : undefined}
          >
            {label}
          </Link>
        ))}
      </nav>
      <LoadingRegion label="Loading user records" navigation variant="table">
        {section ? (
          <Records records={result.records} />
        ) : (
          <dl className="member-summary">
            {account.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </LoadingRegion>
      {section && (result.page > 1 || result.more) && (
        <nav className="row" aria-label="Results pages">
          {result.page > 1 && (
            <Link className="button button-outline" to={historyLink(result.page - 1)}>
              Previous
            </Link>
          )}
          <span>Page {result.page}</span>
          {result.more && (
            <Link className="button button-outline" to={historyLink(result.page + 1)}>
              Next
            </Link>
          )}
        </nav>
      )}
    </Panel>
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';
