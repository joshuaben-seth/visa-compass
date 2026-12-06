import { LoadingOutlet } from '@/components/route-loading.tsx';
import { LoadingRegion, matchesLoadingSource } from '@/components/loading-region.tsx';
import { Skeleton } from '@/components/skeleton.tsx';
import { DataTable } from '@/routes/admin/components/tables.tsx';
import assert from 'node:assert/strict';
import { createElement as element } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { test } from 'node:test';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

async function initialized(router: ReturnType<typeof createMemoryRouter>) {
  if (router.state.initialized) return;
  await new Promise<void>((resolve) => {
    const unsubscribe = router.subscribe((state) => {
      if (state.initialized) {
        unsubscribe();
        resolve();
      }
    });
  });
}

const session = { session: { user: { role: 'admin', canManageTeam: true } } };

function Shell() {
  return element(
    'div',
    { className: 'shell' },
    element(
      'nav',
      { 'aria-label': 'Main navigation' },
      'Applications Documents Profile Backoffice',
    ),
    element(LoadingOutlet),
  );
}

function AdminShell() {
  return element(
    'section',
    null,
    element('nav', { 'aria-label': 'Backoffice sections' }, 'Users Providers'),
    element(LoadingOutlet, { admin: true }),
  );
}

function UserTable() {
  return element(
    'section',
    null,
    element('h1', null, 'Registered users'),
    element(
      'form',
      { role: 'search' },
      element('input', {
        name: 'q',
        'aria-label': 'Search users',
        defaultValue: 'Ada',
      }),
    ),
    element(DataTable, { headings: ['User', 'Role'], rows: [['Ada', 'Member']] }),
  );
}

test('route skeletons replace only pending page content and preserve both navigation levels', async () => {
  const wait = deferred();
  const router = createMemoryRouter(
    [
      {
        id: 'root',
        loader: () => session,
        Component: Shell,
        children: [
          { path: 'plans', element: element('h1', null, 'Your applications') },
          {
            path: 'admin',
            Component: AdminShell,
            children: [
              { path: 'users', Component: UserTable },
              {
                path: 'providers',
                loader: () => wait.promise,
                element: element('h1', null, 'Loaded providers'),
              },
            ],
          },
        ],
      },
    ],
    { initialEntries: ['/admin/users'] },
  );
  await initialized(router);
  try {
    const transition = router.navigate('/admin/providers');
    const markup = renderToStaticMarkup(element(RouterProvider, { router }));
    assert.match(markup, /data-loading-path="\/admin\/providers"/);
    assert.match(markup, /aria-label="Main navigation"/);
    assert.match(markup, /aria-label="Backoffice sections"/);
    assert.equal((markup.match(/data-loading-path=/g) || []).length, 1);
    assert.match(markup, /route-content" hidden=""/);
    wait.resolve();
    await transition;
    const ready = renderToStaticMarkup(element(RouterProvider, { router }));
    assert.doesNotMatch(ready, /data-loading-path=/);
    assert.match(ready, /Loaded providers/);
  } finally {
    wait.resolve();
    router.dispose();
  }
});

test('server-backed filters skeletonize table rows while retaining headings and filters', async () => {
  const wait = deferred();
  let filtering = false;
  const router = createMemoryRouter(
    [
      {
        id: 'root',
        loader: () => session,
        Component: Shell,
        children: [
          {
            path: 'admin',
            Component: AdminShell,
            children: [
              {
                path: 'users',
                loader: () => (filtering ? wait.promise : null),
                Component: UserTable,
              },
            ],
          },
        ],
      },
    ],
    { initialEntries: ['/admin/users'] },
  );
  await initialized(router);
  try {
    filtering = true;
    const fields = new FormData();
    fields.set('q', 'Ada');
    const transition = router.navigate('/admin/users', {
      formMethod: 'get',
      formData: fields,
    });
    const markup = renderToStaticMarkup(element(RouterProvider, { router }));
    assert.doesNotMatch(markup, /data-loading-path=/);
    assert.match(markup, /Registered users/);
    assert.match(markup, /aria-label="Search users"/);
    assert.match(markup, /<th scope="col">User/);
    assert.match(markup, /Loading table rows/);
    assert.equal((markup.match(/<tr aria-hidden="true">/g) || []).length, 1);
    assert.doesNotMatch(markup, /<td>Ada<\/td>/);
    wait.resolve();
    await transition;
    assert.doesNotMatch(
      renderToStaticMarkup(element(RouterProvider, { router })),
      /Loading table rows/,
    );
  } finally {
    wait.resolve();
    router.dispose();
  }
});

test('a failed navigation clears its skeleton and renders the route error', async () => {
  const wait = deferred();
  const router = createMemoryRouter(
    [
      {
        id: 'root',
        loader: () => session,
        Component: Shell,
        children: [
          { path: 'plans', element: element('h1', null, 'Applications') },
          {
            path: 'documents',
            loader: async () => {
              await wait.promise;
              throw new Error('Document read failed');
            },
            element: element('p', null, 'Documents'),
            errorElement: element('p', { role: 'alert' }, 'Unable to load documents'),
          },
        ],
      },
    ],
    { initialEntries: ['/plans'] },
  );
  await initialized(router);
  try {
    const transition = router.navigate('/documents');
    assert.match(
      renderToStaticMarkup(element(RouterProvider, { router })),
      /data-loading-path="\/documents"/,
    );
    wait.resolve();
    await transition;
    const markup = renderToStaticMarkup(element(RouterProvider, { router }));
    assert.doesNotMatch(markup, /data-loading-path=/);
    assert.match(markup, /Unable to load documents/);
  } finally {
    wait.resolve();
    router.dispose();
  }
});

test('local loading sources distinguish operations, record IDs, methods and exact paths', () => {
  const source = {
    path: '/api/admin/providers',
    operation: 'provider',
    values: { id: 'govuk' },
  };
  assert.equal(
    matchesLoadingSource(source, '/api/admin/providers', 'POST', 'provider', {
      id: 'govuk',
    }),
    true,
  );
  assert.equal(
    matchesLoadingSource(source, '/api/admin/providers', 'POST', 'provider', {
      id: 'sherpa',
    }),
    false,
  );
  assert.equal(
    matchesLoadingSource(source, '/api/admin/providers', 'POST', 'default', {
      id: 'govuk',
    }),
    false,
  );
  assert.equal(matchesLoadingSource(source, '/api/profile', 'PATCH', undefined), false);
  assert.equal(
    matchesLoadingSource(
      { path: '/api/profile', exact: true },
      '/api/profile/passports/NG',
      'PUT',
      undefined,
    ),
    false,
  );
  assert.equal(
    matchesLoadingSource(
      { path: '/api/profile/passports', method: 'PUT' },
      '/api/profile/passports/NG',
      'DELETE',
      undefined,
    ),
    false,
  );
});

test('skeletons announce one local status and ready regions render real content', async () => {
  const markup = renderToStaticMarkup(
    element(Skeleton, { label: 'Loading documents', variant: 'rows', count: 2 }),
  );
  assert.equal((markup.match(/role="status"/g) || []).length, 1);
  assert.match(markup, /aria-hidden="true"/);
  const router = createMemoryRouter([
    {
      path: '/',
      element: element(LoadingRegion, {
        label: 'Loading notes',
        children: element('p', null, 'Saved note'),
      }),
    },
  ]);
  try {
    const ready = renderToStaticMarkup(element(RouterProvider, { router }));
    assert.match(ready, /Saved note/);
    assert.doesNotMatch(ready, /role="status"/);
  } finally {
    router.dispose();
  }
});
