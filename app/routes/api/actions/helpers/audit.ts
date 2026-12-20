import { HttpError } from '@/routes/api/shared/http.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { staffPages } from '@shared/staff-pages.ts';
import { type Member } from '@shared/types.ts';
import { type Env } from '@workers/env.ts';
import { eq } from 'drizzle-orm';

export function describe(
  method: string,
  parts: string[],
): [string, string | null | undefined] | undefined {
  const [section, id, operation, file] = parts;
  const generic = { POST: 'Create', PUT: 'Update', PATCH: 'Change', DELETE: 'Remove' }[
    method
  ];
  if (method === 'GET') {
    if (section === 'users' && id && operation !== 'photo')
      return ['View user ' + (operation || 'profile'), id];
    if (section === 'support' && id === 'reviews' && file)
      return ['View review document', file];
    return;
  }
  if (!generic) return;
  switch (section) {
    case 'countries':
      return ['Update enabled countries', null];
    case 'pathways':
      if (method === 'POST' && !operation) {
        if (id === 'publish') return ['Bulk publish pathways', null];
        if (id === 'archive') return ['Bulk archive pathways', null];
        if (id === 'restore') return ['Bulk restore pathways', null];
      }
      return [
        {
          'human-review': 'Mark pathway reviewed',
          archive: 'Archive pathway',
          restore: 'Restore pathway',
        }[operation] || generic + ' pathway',
        id,
      ];
    case 'team':
      return [
        method === 'PUT' ? 'Change staff page access' : generic + ' administrator',
        id,
      ];
    case 'invites':
      return [
        method === 'DELETE'
          ? 'Revoke invitation'
          : method === 'PUT'
            ? 'Change invitation access'
            : 'Create invitation',
        id,
      ];
    case 'validation':
      return ['Update validation request', id];
    case 'providers':
      return ['Update visa provider settings', null];
    case 'billing':
      return [
        {
          settings: 'Update free access limits',
          'review-settings': 'Update document review pricing',
          filing: 'Update government filing pricing',
        }[id] || 'Set subscription price',
        id,
      ];
    case 'support':
      if (id === 'jobs') return ['Refresh private provider check', operation];
      if (file === 'jobs') return ['Request private provider check', operation];
      return [
        {
          reviews: 'Update document review',
          enquiries: 'Reply to enquiry',
          settings: 'Update review settings',
        }[id] || 'Update support',
        operation,
      ];
    case 'research':
      return [
        {
          job: method === 'PATCH' ? 'Stop research job' : 'Start research job',
          preference: 'Set research model',
          discover: 'Discover pathways',
          detail: 'Research pathway details',
        }[id] || 'Run research',
        null,
      ];
    default:
      return [generic + ' request', null];
  }
}

// Record the attempt before the handler runs. An interrupted request retains an unconfirmed outcome.
export async function auditAdminAction(
  env: Env,
  user: Member | null,
  module: string,
  request: Request,
  url: URL,
  run: () => Promise<Response>,
) {
  const entry = describe(request.method, url.pathname.split('/').slice(3));
  const auditModule = ['review-pricing', 'filing-pricing'].includes(module)
    ? 'billing'
    : module;
  if (
    !entry ||
    user?.role !== 'admin' ||
    !staffPages.some(([key]) => key === auditModule)
  )
    return run();
  const [action, target] = entry;
  const record = await database(env.DB)
    .insert(schema.adminActions)
    .values({
      actorId: user.id,
      actorEmail: user.email,
      module: auditModule,
      action: action.slice(0, 120),
      target: (target || '').slice(0, 120),
    })
    .run();
  let status = 500;
  try {
    const response = await run();
    status = response.status;
    return response;
  } catch (error) {
    if (error instanceof HttpError) status = error.status;
    throw error;
  } finally {
    // A finalization failure must not invite a retry of a mutation that already succeeded.
    await database(env.DB)
      .update(schema.adminActions)
      .set({ status: status })
      .where(eq(schema.adminActions.id, record.meta.last_row_id))
      .run()
      .catch(() =>
        console.error('Could not finalize admin action', record.meta.last_row_id),
      );
  }
}
