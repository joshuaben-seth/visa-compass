import { DurableObject } from 'cloudflare:workers';

export class ActionLimits extends DurableObject {
  async allow(maximum:number, windowMs:number) {
    const now = Date.now();
    const allowed = this.ctx.storage.transactionSync(() => {
      const sql = this.ctx.storage.sql;
      sql.exec('CREATE TABLE IF NOT EXISTS quota (id INTEGER PRIMARY KEY, used INTEGER NOT NULL, expires INTEGER NOT NULL)');
      const [previous] = sql.exec<{used:number;expires:number}>('SELECT used, expires FROM quota WHERE id = 1').toArray();
      const current = previous?.expires > now ? previous : { used: 0, expires: now + windowMs };
      if (current.used >= maximum) return false;
      sql.exec('INSERT OR REPLACE INTO quota VALUES (1, ?, ?)', current.used + 1, current.expires);
      return true;
    });
    return allowed;
  }
}

export class RetiredValidation extends DurableObject {
  async alarm() {}
}
