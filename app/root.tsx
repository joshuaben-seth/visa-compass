import { Icon } from '@/components/icon.tsx';
import { LanguageChooser } from '@/components/language.tsx';
import { Button, JsonForm } from '@/components/ui.tsx';
import { screenView } from '@/lib/analytics.ts';
import { cloudflareContext, nonceContext, visitorContext } from '@/lib/context.ts';
import { getUser } from '@/routes/api/auth/helpers/authentication.ts';
import {
  notificationCount,
  sessionResponse,
} from '@/routes/api/session/helpers/session-data.ts';
import { type Session } from '@shared/types.ts';
import { useEffect, useRef } from 'react';
import {
  data,
  Link,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useLoaderData,
  useLocation,
  useMatches,
  useNavigation,
  type ShouldRevalidateFunctionArgs,
} from 'react-router';
import { type Route } from './+types/root';

export const links = () => [
  { rel: 'stylesheet', href: '/styles.css' },
  { rel: 'icon', type: 'image/svg+xml', href: '/guide-mark.svg' },
  { rel: 'apple-touch-icon', href: '/icon-192.png' },
  { rel: 'manifest', href: '/manifest.webmanifest' },
];

export const meta = () => [
  { title: 'VisaCompass | Plan your next move' },
  {
    name: 'description',
    content:
      'Explore visa pathways, build a checklist, and get ready for your next move.',
  },
];

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const url = new URL(request.url);
  const user = await getUser(request, env, url);
  const guest = context.get(visitorContext);
  const response = await sessionResponse(
    env,
    user,
    guest,
    user ? 'user:' + user.id : 'visitor:' + guest.id,
  );
  const session = (await response.json()) as Session;
  const unread = user
    ? ((await (await notificationCount(env, user)).json())?.unread ?? 0)
    : 0;
  return data(
    { session, unread, nonce: context.get(nonceContext) },
    { headers: response.headers },
  );
}

export function shouldRevalidate({ formMethod }: ShouldRevalidateFunctionArgs) {
  return Boolean(formMethod);
}

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, viewport-fit=cover"
        />
        <meta name="theme-color" content="#F5EBDC" />
        <Meta />
        <Links />
      </head>
      <body>{children}</body>
    </html>
  );
}

function PolicyNotice({ session }: { session: Session }) {
  const ref = useRef<HTMLElement>(null);
  const policy = session.policies?.pending[0];
  const version = policy ? session.policies?.versions[policy] : undefined;
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new ResizeObserver(() =>
      document.documentElement.style.setProperty(
        '--notice-space',
        policy ? node.offsetHeight + 12 + 'px' : '0px',
      ),
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [policy]);
  return (
    <aside ref={ref} id="policy-notice" aria-label="Website notices" hidden={!policy}>
      {policy && (
        <JsonForm
          action="/api/policies/accept"
          className=""
          transform={() => ({ accepted: { [policy]: version } })}
        >
          <strong>
            {policy === 'cookies' ? 'Cookie notice' : 'Terms and conditions'}
          </strong>
          <p>
            {policy === 'cookies'
              ? 'We use cookies to keep you signed in and remember your free pathway views.'
              : 'Our terms cover pathway guidance, saved documents and subscriptions.'}
          </p>
          <div className="row">
            <Button type="submit">
              {policy === 'cookies' ? 'Accept cookies' : 'Agree to terms'}
            </Button>
            <Link to={'/' + policy} target="_blank">
              Read {policy === 'cookies' ? 'cookie notice' : 'terms'}
            </Link>
          </div>
        </JsonForm>
      )}
    </aside>
  );
}

export default function App() {
  const { session, nonce, unread } = useLoaderData<typeof loader>();
  const navigation = useNavigation();
  const location = useLocation();
  const route = location.pathname.split('/')[1] || 'explore';
  const area =
    (
      {
        quiz: 'explore',
        pathway: 'explore',
        plan: 'plans',
        account: 'profile',
        updates: 'notifications',
        'sign-in': 'profile',
        register: 'profile',
      } as Record<string, string>
    )[route] ?? route;
  const backPath =
    route === 'plan'
      ? '/plans'
      : route === 'admin' && /\/(new|edit)$/.test(location.pathname)
        ? '/admin/pathways'
        : '/';
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const node = nav.current;
    if (!node) return;
    const observer = new ResizeObserver(() => {
      if (getComputedStyle(node).position === 'fixed') {
        document.documentElement.style.setProperty(
          '--nav-height',
          node.offsetHeight + 'px',
        );
      } else document.documentElement.style.removeProperty('--nav-height');
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const matches = useMatches();
  useEffect(() => {
    const current = matches.at(-1);
    if (!current) return;
    const handle = current.handle as { screen?: string; idParam?: string };
    if (handle?.screen)
      screenView(
        session,
        handle.screen,
        (handle.idParam ? current.params[handle.idParam] : '') || '',
      );
  }, [location.key, session.user?.id]);
  const privatePage = matches.some(
    (match) => (match.handle as { private?: boolean })?.private,
  );
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="site-header">
        <div className="header-content">
          <Link
            id="mobile-back"
            className="icon-button"
            to={backPath}
            aria-label={
              backPath === '/plans'
                ? 'Back to Applications'
                : backPath === '/admin/pathways'
                  ? 'Back to pathways'
                  : 'Back to Explore'
            }
            hidden={route === 'explore'}
          >
            <Icon name="back" />
          </Link>
          <Link className="brand" to="/" aria-label="VisaCompass home">
            <img src="/guide-mark.svg" alt="" width="32" height="32" />
            VisaCompass
          </Link>
          <nav ref={nav} className="nav" id="navigation" aria-label="Main navigation">
            <Link to="/" aria-current={area === 'explore' ? 'page' : undefined}>
              <Icon name="explore" />
              <span>Explore</span>
            </Link>
            <Link to="/plans" aria-current={area === 'plans' ? 'page' : undefined}>
              <Icon name="plans" />
              <span>Applications</span>
            </Link>
            <Link
              to="/documents"
              aria-current={area === 'documents' ? 'page' : undefined}
            >
              <Icon name="documents" />
              <span>Documents</span>
            </Link>
            <Link to="/profile" aria-current={area === 'profile' ? 'page' : undefined}>
              <Icon name="profile" />
              <span>Profile</span>
            </Link>
            {session.user?.role === 'admin' && (
              <Link
                to="/admin"
                id="admin-link"
                aria-current={area === 'admin' ? 'page' : undefined}
              >
                <Icon name="admin" />
                <span>Backoffice</span>
              </Link>
            )}
          </nav>
          <LanguageChooser
            enabled={Boolean(session.translationEnabled)}
            excluded={privatePage}
          />
          <div id="account" hidden={Boolean(session.user)}>
            <Link
              to={session.user ? '/profile' : '/sign-in'}
              className="button button-outline"
            >
              {session.user ? session.user.name : 'Sign in'}
            </Link>
          </div>
          {unread > 0 && (
            <Link
              id="notifications"
              className="icon-button"
              to="/notifications"
              aria-label={unread + ' unread notifications'}
              title="Notifications"
            >
              <Icon name="notifications" />
            </Link>
          )}
        </div>
      </header>
      <main
        id="main"
        className="shell"
        tabIndex={-1}
        aria-busy={navigation.state !== 'idle'}
      >
        <div id="page" data-area={area} translate={privatePage ? 'no' : undefined}>
          <Outlet />
        </div>
        {navigation.state !== 'idle' && (
          <p className="muted" role="status">
            Loading...
          </p>
        )}
      </main>
      <footer className="shell footer">
        <span className="brand">
          <img src="/guide-mark.svg" alt="" width="24" height="24" />
          VisaCompass
        </span>
        <div>
          <Link to="/about">About</Link>
          <Link to="/terms">Terms</Link>
          <Link to="/cookies">Cookies</Link>
          <Link to="/privacy">Privacy</Link>
        </div>
      </footer>
      <PolicyNotice session={session} />
      <ScrollRestoration nonce={nonce} />
      <Scripts nonce={nonce} />
    </>
  );
}
