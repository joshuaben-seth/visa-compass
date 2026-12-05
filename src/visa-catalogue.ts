import { first, rows, write } from './http.ts';
import { ImmigrationOK, Sherpa } from './visa-feeds.ts';
import type { Env } from './env.ts';
export const providerNames = { immigrationok: 'ImmigrationOK', sherpa: 'Sherpa', opaige: 'Opaige' };
export async function beginImports(env: Env, only?: string) {
  await write(
    env.DB,
    `UPDATE visa_providers SET run_id=lower(hex(randomblob(16))),cursor='{}',lease_until=0,last_error=NULL
    WHERE enabled=1 AND id IN ('sherpa','immigrationok') AND run_id IS NULL AND (? IS NULL OR id=?)`,
    only ?? null,
    only ?? null,
  );
  await advanceImports(env);
}
async function canonical(env, provider, record, aliases, known) {
  const mapped = aliases.get(record.external);
  if (mapped) return { id: mapped, ambiguous: false };
  const slug = (s) =>
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  const exact = known.filter(
    (p) =>
      p.country_code === record.country &&
      p.category === record.category &&
      ((record.source && record.source === p.source && slug(p.title) === slug(record.title)) ||
        (!p.imported && slug(p.title) === slug(record.title))),
  );
  if (exact.length === 1) return { id: exact[0].id, ambiguous: false };
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(
      [record.country, record.category, slug(record.identity) || record.identity].join('|'),
    ),
  );
  const id =
    'visa-' +
    record.country.toLowerCase() +
    '-' +
    Array.from(new Uint8Array(bytes).slice(0, 12), (n) => n.toString(16).padStart(2, '0')).join('');
  const ambiguous = known.some(
    (p) =>
      p.id !== id &&
      p.country_code === record.country &&
      p.category === record.category &&
      slug(p.title) === slug(record.title),
  );
  return { id, ambiguous };
}
async function advance(env: Env, p) {
  const until = Date.now() + 120000;
  const locked = await write(
    env.DB,
    'UPDATE visa_providers SET lease_until=? WHERE id=? AND run_id=? AND enabled=1 AND lease_until<?',
    until,
    p.id,
    p.run_id,
    Date.now(),
  );
  if (!locked.meta.changes) return;
  try {
    const feed = p.id === 'sherpa' ? new Sherpa(env) : new ImmigrationOK(env);
    const cursor = JSON.parse(p.cursor),
      objectKey = 'visa-catalogue/' + p.id + '/' + p.run_id;
    let records, next;
    if (cursor.staged) {
      const cached = await env.DOCUMENTS.get(cursor.staged);
      if (!cached) throw new Error('Staged provider page expired. Start a fresh import.');
      const staged = await cached.json<{ records: import('./visa-feeds.ts').VisaRecord[]; next: object | null }>();
      records = staged.records.slice(cursor.offset);
      next = staged.next;
    } else ({ records, next } = await feed.page(cursor));
    if (records.length > 12) {
      const key = cursor.staged || objectKey + '-' + crypto.randomUUID();
      if (!cursor.staged) await env.DOCUMENTS.put(key, JSON.stringify({ records, next }));
      next = { staged: key, offset: (cursor.offset || 0) + 12 };
      records = records.slice(0, 12);
    }
    const aliases = new Map(
      (await rows(env.DB, 'SELECT external_id,pathway_id FROM visa_aliases WHERE provider=?', p.id)).map((r) => [
        r.external_id,
        r.pathway_id,
      ]),
    );
    const known = await rows(env.DB, 'SELECT id,country_code,title,category,source,imported FROM pathways');
    const batch = [];
    const day = new Date().toISOString();
    for (const r of records) {
      const { id: path, ambiguous } = await canonical(env, p.id, r, aliases, known);
      if (!known.some((p) => p.id === path))
        known.push({
          id: path,
          country_code: r.country,
          category: r.category,
          title: r.title,
          source: r.source,
          imported: 1,
        });
      const expiry = Math.min(
        Date.now() + 86400000 * p.ttl_days,
        r.validUntil ? Date.parse(r.validUntil) : Infinity,
      );
      if (!Number.isFinite(expiry)) throw new Error('Invalid source expiry date');
      batch.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO pathways(id,country,country_code,title,category,summary,eligibility,requirements,source,fees,timing,published,reviewed_on,imported)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,1,?,1)`,
        ).bind(
          path,
          r.name,
          r.country,
          r.title,
          r.category,
          r.summary,
          r.eligibility,
          JSON.stringify(r.requirements),
          r.source,
          r.fees,
          r.timing,
          day.slice(0, 10),
        ),
        env.DB.prepare(
          'INSERT OR REPLACE INTO visa_sources(provider,run,external_id,pathway_id,payload,expires,needs_mapping) VALUES (?,?,?,?,?,?,?)',
        ).bind(
          p.id,
          p.run_id,
          r.external,
          path,
          JSON.stringify(r),
          new Date(expiry).toISOString(),
          Number(ambiguous),
        ),
      );
      if (batch.length >= 80) await env.DB.batch(batch.splice(0));
    }
    if (batch.length) await env.DB.batch(batch);
    if (next) {
      if (JSON.stringify(next) === p.cursor) throw new Error('Provider repeated a catalogue page');
      await write(
        env.DB,
        'UPDATE visa_providers SET cursor=?,lease_until=0 WHERE run_id=? AND lease_until=?',
        JSON.stringify(next),
        p.run_id,
        until,
      );
    } else {
      await env.DB.batch([
        env.DB.prepare(
          'UPDATE visa_providers SET active_run=run_id,run_id=NULL,cursor=NULL,checked_at=?,lease_until=0,last_error=NULL WHERE run_id=? AND enabled=1 AND lease_until=?',
        ).bind(day, p.run_id, until),
        env.DB.prepare(
          'UPDATE pathways SET revision=revision+1,import_version=s.signature FROM (SELECT pathway_id,group_concat(payload,char(10) ORDER BY provider,external_id) signature FROM current_visa_sources GROUP BY pathway_id) s WHERE imported=1 AND pathways.id=s.pathway_id AND import_version IS NOT s.signature',
        ),
        env.DB.prepare('UPDATE directory_version SET token=lower(hex(randomblob(16)))'),
        env.DB.prepare(
          'DELETE FROM visa_sources WHERE provider=? AND NOT EXISTS (SELECT 1 FROM visa_providers p WHERE p.id=? AND (p.active_run=visa_sources.run OR p.run_id=visa_sources.run))',
        ).bind(p.id, p.id),
      ]);
    }
    if (cursor.staged && next?.staged !== cursor.staged) await env.DOCUMENTS.delete(cursor.staged);
  } catch (e) {
    if (e.retryable || e.name === 'TimeoutError' || e instanceof TypeError) {
      await write(
        env.DB,
        'UPDATE visa_providers SET last_error=?,lease_until=? WHERE id=? AND run_id=? AND lease_until=?',
        'Provider request delayed. The next scheduled run will retry.',
        Date.now() + 60000,
        p.id,
        p.run_id,
        until,
      );
      return;
    }
    await write(
      env.DB,
      'UPDATE visa_providers SET last_error=?,run_id=NULL,cursor=NULL,lease_until=0 WHERE id=? AND run_id=? AND lease_until=?',
      String(e.message).slice(0, 180),
      p.id,
      p.run_id,
      until,
    );
  }
}
export async function advanceImports(env: Env) {
  for (const p of await rows(
    env.DB,
    'SELECT * FROM visa_providers WHERE enabled=1 AND run_id IS NOT NULL AND lease_until<?',
    Date.now(),
  ))
    await advance(env, p);
}
export async function enrichPathway(
  env: Env,
  pathway,
  applicant: { passport?: unknown; residence?: unknown } = {},
) {
  const records = await rows(
    env.DB,
    'SELECT provider,run,payload,expires,enabled,checked_at FROM current_visa_sources WHERE pathway_id=? ORDER BY enabled DESC,provider,external_id',
    pathway.id,
  );
  const variants = records.map((s) => ({
    ...JSON.parse(s.payload),
    provider: s.provider,
    version: s.run,
    checked: s.checked_at,
    expires: s.expires,
    active: !!s.enabled,
  }));
  if (pathway.imported && !pathway.editor_override && variants.length) {
    const current = variants.some((v) => v.active) ? variants.filter((v) => v.active) : variants;
    const suitable = current.filter(
      (v) =>
        (!applicant.passport || !v.passports.length || v.passports.includes(applicant.passport)) &&
        (!applicant.residence || !v.residences?.length || v.residences.includes(applicant.residence)),
    );
    const r = suitable[0] || current[0];
    Object.assign(pathway, {
      title: r.title,
      summary: r.summary,
      source: r.source,
      sourceVersion: r.version,
      rules: r.rules,
      feeLines: r.feeLines,
      residences: r.residences,
      eligibility: r.eligibility,
      timing: r.timing,
      fees: r.fees,
      facts: r.facts,
      reviewed_on: r.checked.slice(0, 10),
      requirements: r.requirements,
      passport_countries: current.some((v) => !v.passports.length)
        ? []
        : [...new Set(current.flatMap((v) => v.passports))],
    });
  }
  return {
    ...pathway,
    informationOnly: Boolean(pathway.imported && !variants.some((v) => v.active)),
    variants: variants.map(({ provider, checked, expires, retail, variant, passports }) => ({
      provider,
      checked,
      expires,
      retail,
      variant,
      passports,
    })),
  };
}
