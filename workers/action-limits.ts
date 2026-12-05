import { limitsMigrations } from '@db/limits-migrations.ts';
import { actionQuota } from '@db/limits-storage.ts';
import { DurableObject } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/durable-sqlite';
import { migrate } from 'drizzle-orm/durable-sqlite/migrator';

export class ActionLimits extends DurableObject {
  private readonly db;
  constructor(ctx: DurableObjectState, env: import('@workers/env.ts').Env) {
    super(ctx, env);
    this.db = drizzle(ctx.storage);
    void ctx.blockConcurrencyWhile(() => migrate(this.db, limitsMigrations));
  }
  async allow(maximum: number, windowMs: number): Promise<boolean> {
    const now = Date.now();
    return this.db.transaction((tx) => {
      const previous = tx.select().from(actionQuota).where(eq(actionQuota.id, 1)).get();
      const current =
        previous && previous.expires > now
          ? previous
          : { used: 0, expires: now + windowMs };
      if (current.used >= maximum) return false;
      const values = { id: 1, used: current.used + 1, expires: current.expires };
      tx.insert(actionQuota)
        .values(values)
        .onConflictDoUpdate({ target: actionQuota.id, set: values })
        .run();
      return true;
    });
  }
}
export class RetiredValidation extends DurableObject {
  async alarm() {}
}
