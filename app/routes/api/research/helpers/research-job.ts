import {
  discoverOfficialSources,
  fetchPathwayResearch,
} from '@/routes/api/research/functions/index.ts';
import { categories } from '@/routes/api/research/helpers/official-sources.ts';
import { researchMigrations } from '@db/research-migrations.ts';
import { researchDrafts, researchEvents, researchJob } from '@db/research-storage.ts';
import {
  mergeSection,
  missingFields,
  unfinishedSections,
} from '@shared/research-sections.ts';
import type {
  ResearchCandidate,
  ResearchJobState,
  ResearchQueue,
} from '@shared/research.ts';
import { researchValuesSchema } from '@shared/research.ts';
import { type Env } from '@workers/env.ts';
import { DurableObject } from 'cloudflare:workers';
import { desc, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/durable-sqlite';
import { migrate } from 'drizzle-orm/durable-sqlite/migrator';

interface JobStatus {
  id: string;
  active: boolean;
  stopping: boolean;
  country: string;
  model: string;
  started: number;
  completed: string[];
  candidateKey: string | null;
  activity: { rowid: number; at: number; message: string }[];
  routes?: ResearchCandidate[];
}

export class ResearchJob extends DurableObject<Env> {
  private readonly db;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.db = drizzle(ctx.storage);
    void ctx.blockConcurrencyWhile(() => migrate(this.db, researchMigrations));
  }
  current(): ResearchJobState | null {
    return this.db.select().from(researchJob).get()?.data ?? null;
  }
  save(job: ResearchJobState): void {
    this.db
      .insert(researchJob)
      .values({ id: 1, data: job })
      .onConflictDoUpdate({ target: researchJob.id, set: { data: job } })
      .run();
  }
  putDraft(route: ResearchCandidate): void {
    this.db
      .insert(researchDrafts)
      .values({ key: route.key, data: route })
      .onConflictDoUpdate({ target: researchDrafts.key, set: { data: route } })
      .run();
  }
  log(message: string): void {
    this.db.insert(researchEvents).values({ at: Date.now(), message }).run();
  }
  drafts(): ResearchCandidate[] {
    return this.db
      .select()
      .from(researchDrafts)
      .orderBy(sql`rowid`)
      .all()
      .flatMap((row) => (row.data ? [row.data] : []));
  }
  status(received?: string) {
    const j = this.current();
    if (!j) return null;
    const activity = this.db
      .select({
        rowid: sql<number>`rowid`,
        at: researchEvents.at,
        message: researchEvents.message,
      })
      .from(researchEvents)
      .orderBy(desc(sql`rowid`))
      .limit(400)
      .all()
      .reverse()
      .map((row) => ({
        rowid: row.rowid,
        at: row.at ?? 0,
        message: row.message ?? '',
      }));
    const result: JobStatus = {
      id: j.id,
      active: j.active,
      stopping: j.stopping,
      country: j.country,
      model: j.model,
      started: j.started,
      activity,
      completed: j.completed,
      candidateKey: j.candidateKey,
    };
    if (!j.active && received !== j.id) result.routes = this.drafts();
    return result;
  }
  async start(input: ResearchQueue, name: string) {
    if (this.current()?.active) return this.status();
    const j = {
      id: crypto.randomUUID(),
      country: input.country,
      name,
      model: input.model,
      active: true,
      stopping: false,
      started: Date.now(),
      candidateKey: input.candidateKey || null,
      completed: categories.filter((c) => input.completed?.includes(c)),
      category: 0,
      row: 0,
      section: 0,
      attempt: 0,
      failures: 0,
    };
    this.ctx.storage.transactionSync(() => {
      this.db.delete(researchDrafts).run();
      this.db.delete(researchEvents).run();
      for (const r of input.routes) this.putDraft(r);
      this.save(j);
      this.log('Starting research for ' + name + '.');
    });
    await this.ctx.storage.setAlarm(Date.now());
    return this.status();
  }
  stop(id: string) {
    const j = this.current();
    if (j?.active && j.id === id) {
      j.stopping = true;
      this.save(j);
    }
    return this.status();
  }
  async alarm() {
    const j = this.current();
    if (!j?.active) return;
    const drafts = this.drafts();
    const category = j.candidateKey
      ? null
      : categories.slice(j.category).find((c) => !j.completed.includes(c));
    const route = drafts[j.row];
    if (j.stopping || (!category && !route)) {
      j.active = false;
      if (!j.stopping && !j.failures && !j.candidateKey) j.completed = [];
      this.save(j);
      this.log(
        (j.stopping ? 'Research paused. ' : 'Research finished. ') +
          drafts.length +
          ' pathways awaiting review for ' +
          j.name +
          '.' +
          (j.failures ? ' ' + j.failures + ' checks need another attempt.' : ''),
      );
      return;
    }
    const sections = route && unfinishedSections(route);
    const section = sections?.[j.section];
    const input: { country: string; model: string; seen?: string[]; title?: string } = {
      country: j.country,
      model: j.model,
    };
    try {
      if (category) {
        Object.assign(input, {
          category,
          seen: drafts.map((r) => r.originalTitle || r.values.title),
        });
        j.category = categories.indexOf(category);
      } else if (section) {
        Object.assign(input, {
          title: route.originalTitle || route.values.title,
          source: route.values.source,
          section: section.id,
          missing: missingFields(route, section),
        });
      }
      if (category || section) {
        const action = category ? 'discover' : 'detail';
        this.log(
          category
            ? 'Searching ' + j.name + ' for ' + category.toLowerCase() + ' pathways…'
            : 'Checking ' + section.label.toLowerCase() + ' for ' + input.title + '…',
        );
        const url = new URL('https://internal/api/admin/research/' + action);
        const request = new Request(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        });
        if (category) {
          const result = await (
            await discoverOfficialSources(request, this.env)
          ).json();

          const seen = new Set((input.seen ?? []).map((t) => t.toLowerCase()));
          let added = 0;
          for (const { title, source, reason, confidence } of result.routes) {
            if (seen.has(title.toLowerCase())) continue;
            seen.add(title.toLowerCase());
            added++;
            const proof = { source, reason, confidence };
            this.putDraft({
              key: crypto.randomUUID(),
              country: j.country,
              model: j.model,
              originalTitle: title,
              pending: true,
              values: researchValuesSchema.parse({
                country_code: j.country,
                title,
                source,
                reviewed_on: '',
                requirements: [],
                facts: {},
              }),
              proofs: {
                title: { ...proof, original: title },
                source: { ...proof, original: source },
              },
            });
          }
          this.log('Found ' + added + ' new ' + category.toLowerCase() + ' pathways.');
          if (!result.more) j.completed.push(category);
          else if (!added) throw new Error('The catalogue returned repeated results.');
        } else {
          const result = await (await fetchPathwayResearch(request, this.env)).json();
          mergeSection(route, section, result);
          this.putDraft(route);
          if (unfinishedSections(route).includes(section))
            throw new Error('More evidence is needed.');
          j.attempt = 0;
        }
      } else {
        j.row++;
        j.section = 0;
        j.attempt = 0;
      }
    } catch (error) {
      this.log((category || section?.label || 'Research') + ': ' + error.message);
      if (category) {
        j.category++;
        j.failures++;
      } else if (++j.attempt >= 2) {
        j.section++;
        j.attempt = 0;
        j.failures++;
      }
      if ([400, 401, 403, 428].includes(error.status)) {
        j.active = false;
        this.log('Research stopped. ' + error.message);
      }
    }
    j.stopping = this.current()?.stopping ?? j.stopping;
    this.save(j);
    if (j.active) await this.ctx.storage.setAlarm(Date.now());
  }
}
