import { billingMode } from '@/routes/api/billing/helpers/access.ts';
import {
  authenticatedEvent,
  processEvents,
} from '@/routes/api/billing/helpers/subscriptions.ts';
import { sendRefunds } from '@/routes/api/plans/helpers/orders.ts';
import { serviceWork } from '@/routes/api/plans/helpers/work.ts';
import { json } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
export const processBachsWebhook = endpoint(
  { public: true, csrfExempt: true },
  async ({ request, env, ctx }) => {
    const event = await authenticatedEvent(request, env);
    await database(env.DB)
      .insert(schema.billingEvents)
      .values({ mode: billingMode(env), id: event.id, payload: JSON.stringify(event) })
      .onConflictDoNothing()
      .run();
    ctx.waitUntil(
      processEvents(env).then(() => Promise.all([serviceWork(env), sendRefunds(env)])),
    );
    return json({ received: true });
  },
);
