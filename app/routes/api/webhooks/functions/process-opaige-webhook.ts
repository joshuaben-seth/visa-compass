import { billingMode } from '@/routes/api/billing/helpers/access.ts';
import { HttpError, json, readBytes } from '@/routes/api/shared/http.ts';
import { endpoint } from '@/routes/api/shared/index.ts';
import { database } from '@db/client.ts';
import * as schema from '@db/schema.ts';
import { and, eq, notExists, or } from 'drizzle-orm';
export const processOpaigeWebhook = endpoint(
  { public: true, csrfExempt: true },
  async ({ request, env }) => {
    if (!env.OPAIGE_WEBHOOK_SECRET)
      throw new HttpError(503, 'Provider callbacks are awaiting configuration.');
    const raw = await readBytes(request, 200000);
    const parts = Object.fromEntries(
      (request.headers.get('Opaige-Signature') || '')
        .split(',')
        .map((p) => p.trim().split('=')),
    );
    if (
      !/^\d+$/.test(parts.t) ||
      Math.abs(Date.now() / 1000 - Number(parts.t)) > 300 ||
      !/^[\da-f]{64}$/i.test(parts.v1)
    )
      throw new HttpError(401, 'Invalid callback signature.');
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(env.OPAIGE_WEBHOOK_SECRET),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const prefix = new TextEncoder().encode(parts.t + '.');
    const message = new Uint8Array(prefix.length + raw.length);
    message.set(prefix);
    message.set(raw, prefix.length);
    if (
      !(await crypto.subtle.verify(
        'HMAC',
        key,
        Uint8Array.from(parts.v1.match(/../g), (s) => parseInt(String(s), 16)),
        message,
      ))
    )
      throw new HttpError(401, 'Invalid callback signature.');
    const event = JSON.parse(new TextDecoder().decode(raw));
    if (typeof event.id !== 'string' || !event.id)
      throw new HttpError(400, 'Missing provider event ID.');
    await database(env.DB).batch([
      database(env.DB)
        .update(schema.serviceOrders)
        .set({ nextCheck: 0 })
        .where(
          and(
            eq(schema.serviceOrders.mode, billingMode(env)),
            eq(schema.serviceOrders.service, 'filing'),
            or(
              eq(schema.serviceOrders.id, event.data?.ref ?? ''),
              eq(schema.serviceOrders.remoteId, event.data?.intake_id ?? ''),
            ),
            notExists(
              database(env.DB)
                .select({ id: schema.filingEvents.id })
                .from(schema.filingEvents)
                .where(eq(schema.filingEvents.id, event.id)),
            ),
          ),
        ),
      database(env.DB)
        .insert(schema.filingEvents)
        .values({ id: event.id })
        .onConflictDoNothing(),
    ]);
    return json({ received: true });
  },
);
