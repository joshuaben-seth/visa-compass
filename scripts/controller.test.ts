import { controller, type ControllerRoutes } from '@/routes/api/shared/controller.ts';
import { identifier } from '@/routes/api/shared/request.ts';
import { HttpError } from '@shared/http-error.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RouterContextProvider, type LoaderFunctionArgs } from 'react-router';

function request(path: string, method = 'GET'): LoaderFunctionArgs {
  const url = new URL(path, 'https://example.test');
  return {
    request: new Request(url, { method }),
    url,
    pattern: path,
    params: {},
    context: new RouterContextProvider(),
  };
}

test('the shared controller matches parameters and normalizes successful results', async () => {
  const routes: ControllerRoutes = {
    '/api/items/:itemId': { GET: ({ params }) => ({ id: params.itemId }) },
    '/api/created': {
      POST: () =>
        Response.json(
          { saved: true },
          { status: 201, headers: { 'X-Result': 'kept' } },
        ),
    },
    '/api/empty': { DELETE: () => undefined },
  };
  const item = await controller(routes, request('/api/items/abc'));
  assert.equal(item.status, 200);
  assert.deepEqual(await item.json(), { id: 'abc' });
  const created = await controller(routes, request('/api/created', 'POST'));
  assert.equal(created.status, 201);
  assert.equal(created.headers.get('X-Result'), 'kept');
  const empty = await controller(routes, request('/api/empty', 'DELETE'));
  assert.equal(empty.status, 204);
  assert.equal(await empty.text(), '');
  const head = await controller(routes, request('/api/items/abc', 'HEAD'));
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});

test('the shared controller returns proper missing-route, method and error responses', async (t) => {
  t.mock.method(console, 'error', () => {});
  const routes: ControllerRoutes = {
    '/api/read': { GET: () => ({ ok: true }) },
    '/api/conflict': {
      POST: () => {
        const error = new HttpError(409, 'Changed since you opened it.');
        error.details = { revision: 2 };
        throw error;
      },
    },
    '/api/rejected': {
      POST: () => {
        throw Response.json({ error: 'Rejected' }, { status: 422 });
      },
    },
    '/api/failed': {
      GET: () => {
        throw new Error('Private implementation detail');
      },
    },
  };
  assert.equal((await controller(routes, request('/api/missing'))).status, 404);
  const method = await controller(routes, request('/api/read', 'POST'));
  assert.equal(method.status, 405);
  assert.equal(method.headers.get('Allow'), 'GET, HEAD');
  const conflict = await controller(routes, request('/api/conflict', 'POST'));
  assert.equal(conflict.status, 409);
  assert.deepEqual(await conflict.json(), {
    error: 'Changed since you opened it.',
    revision: 2,
  });
  assert.equal(
    (await controller(routes, request('/api/rejected', 'POST'))).status,
    422,
  );
  const failed = await controller(routes, request('/api/failed'));
  assert.equal(failed.status, 500);
  assert.doesNotMatch(await failed.text(), /Private implementation detail/);
});

test('route identifiers reject missing and malformed parameters', () => {
  for (const value of [undefined, '', '../pathway', 'invalid id']) {
    assert.throws(
      () => identifier(value, 'pathway'),
      (error: unknown) => error instanceof HttpError && error.status === 404,
    );
  }
  assert.equal(identifier('canada-study', 'pathway'), 'canada-study');
});

test('the controller uses the framework URL for single-fetch actions', async () => {
  const args = request('/api/policies/accept', 'POST');
  args.request = new Request('https://example.test/api/policies/accept.data', {
    method: 'POST',
  });
  const response = await controller(
    { '/api/policies/accept': { POST: () => ({ saved: true }) } },
    args,
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { saved: true });
});
