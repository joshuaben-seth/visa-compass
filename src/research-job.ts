import type { Env } from './env.ts';
import type { Member } from './types.ts';
import {DurableObject} from 'cloudflare:workers';
import countries from './countries.json' with {type:'json'};
import {body,json,HttpError} from './http.ts';
import {categories,researchRoute,validateModel} from './research.ts';
import {mergeSection,missingFields,unfinishedSections} from './research-sections.ts';

interface JobStatus {
  id: string;
  active: boolean;
  stopping: boolean;
  country: string;
  model: string;
  started: number;
  completed: string[];
  candidateKey: string | null;
  activity: {rowid:number;at:number;message:string}[];
  routes?: unknown[];
}

export async function researchJobs(request: Request,env: Env,user: Member) {
  if (user?.role!=='admin') throw new HttpError(user?403:401,'Administrator access required.');
  const job=env.RESEARCH_JOBS.getByName(user.id);
  if (request.method==='GET') return json(await job.status(new URL(request.url).searchParams.get('received')));
  if (request.method==='PATCH') return json(await job.stop((await body(request)).id));
  if (request.method!=='POST') throw new HttpError(405,'Unknown research action.');
  const input=await body(request,6_000_000);
  const country=countries.find(c=>c.code===input.country);
  if (!country || !Array.isArray(input.routes) || input.routes.some(r=>!r?.key || !r.values?.title || !r.proofs || r.country!==country.code)
      || input.candidateKey && !input.routes.some(r=>r.key===input.candidateKey)) throw new HttpError(400,'Choose a valid research queue.');
  if (!env.OPENROUTER_API_KEY) throw new HttpError(503,'Configure OpenRouter to run research.');
  validateModel(input.model);
  return json(await job.start(input,country.name));
}

export class ResearchJob extends DurableObject<Env> {
  private readonly sql: SqlStorage;
  constructor(ctx: DurableObjectState,env: Env) {
    super(ctx,env);
    this.sql=ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS job (id INTEGER PRIMARY KEY, data TEXT)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS drafts (key TEXT PRIMARY KEY, data TEXT)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS events (at INTEGER, message TEXT)');
  }
  current() {
    const row=this.sql.exec<{data:string}>('SELECT data FROM job').toArray()[0];
    return row && JSON.parse(row.data);
  }
  save(job) { this.sql.exec('INSERT OR REPLACE INTO job VALUES (1,?)',JSON.stringify(job)); }
  putDraft(r) { this.sql.exec('INSERT OR REPLACE INTO drafts VALUES (?,?)',r.key,JSON.stringify(r)); }
  log(message) { this.sql.exec('INSERT INTO events VALUES (?,?)',Date.now(),message); }
  status(received?:string) {
    const j=this.current();
    if (!j) return null;
    const activity=this.sql.exec<{rowid:number;at:number;message:string}>('SELECT * FROM (SELECT rowid,at,message FROM events ORDER BY rowid DESC LIMIT 400) ORDER BY rowid').toArray();
    const result: JobStatus={id:j.id,active:j.active,stopping:j.stopping,country:j.country,model:j.model,started:j.started,activity,completed:j.completed,candidateKey:j.candidateKey};
    if (!j.active && received!==j.id) result.routes=this.sql.exec<{data:string}>('SELECT data FROM drafts ORDER BY rowid').toArray().map(r=>JSON.parse(r.data));
    return result;
  }
  async start(input,name) {
    if (this.current()?.active) return this.status();
    const j={id:crypto.randomUUID(),country:input.country,name,model:input.model,active:true,stopping:false,started:Date.now(),candidateKey:input.candidateKey || null,
      completed:categories.filter(c=>input.completed?.includes(c)),category:0,row:0,section:0,attempt:0,failures:0};
    this.ctx.storage.transactionSync(()=>{
      this.sql.exec('DELETE FROM drafts');this.sql.exec('DELETE FROM events');
      for (const r of input.routes) this.putDraft(r);
      this.save(j);this.log('Starting research for '+name+'.');
    });
    await this.ctx.storage.setAlarm(Date.now());
    return this.status();
  }
  stop(id) {
    const j=this.current();
    if (j?.active && j.id===id) {j.stopping=true;this.save(j);}
    return this.status();
  }
  async alarm() {
    const j=this.current();
    if (!j?.active) return;
    const drafts=this.sql.exec<{data:string}>('SELECT data FROM drafts ORDER BY rowid').toArray().map(r=>JSON.parse(r.data));
    const category=j.candidateKey ? null : categories.slice(j.category).find(c=>!j.completed.includes(c));
    const route=drafts[j.row];
    if (j.stopping || !category && !route) {
      j.active=false;
      if (!j.stopping && !j.failures && !j.candidateKey) j.completed=[];
      this.save(j);this.log((j.stopping?'Research paused. ':'Research finished. ')+drafts.length+' pathways awaiting review for '+j.name+'.'+(j.failures?' '+j.failures+' checks need another attempt.':''));
      return;
    }
    const sections=route && unfinishedSections(route);
    const section=sections?.[j.section];
    const input: {country:string;model:string;seen?:string[];title?:string}={country:j.country,model:j.model};
    try {
      if (category) {
        Object.assign(input,{category,seen:drafts.map(r=>r.originalTitle || r.values.title)});
        j.category=categories.indexOf(category);
      } else if (section) {
        Object.assign(input,{title:route.originalTitle || route.values.title,source:route.values.source,section:section.id,missing:missingFields(route,section)});
      }
      if (category || section) {
        const action=category?'discover':'detail';
        this.log(category?'Searching '+j.name+' for '+category.toLowerCase()+' pathways…':'Checking '+section.label.toLowerCase()+' for '+input.title+'…');
        const url=new URL('https://internal/api/admin/research/'+action);
        const response=await researchRoute(new Request(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)}),this.env,{role:'admin'},url);
        const result=await response.json<{routes?:Record<string,any>[];more?:boolean}>();
        if (category) {
          const seen=new Set(input.seen.map(t=>t.toLowerCase()));let added=0;
          for (const {title,source,reason,confidence} of result.routes) {
            if (seen.has(title.toLowerCase())) continue;
            seen.add(title.toLowerCase());added++;
            const proof={source,reason,confidence};
            this.putDraft({key:crypto.randomUUID(),country:j.country,model:j.model,originalTitle:title,pending:true,values:{country_code:j.country,title,source,reviewed_on:'',requirements:[],facts:{}},proofs:{title:{...proof,original:title},source:{...proof,original:source}}});
          }
          this.log('Found '+added+' new '+category.toLowerCase()+' pathways.');
          if (!result.more) j.completed.push(category);
          else if (!added) throw new Error('The catalogue returned repeated results.');
        } else {
          mergeSection(route,section,result);this.putDraft(route);
          if (unfinishedSections(route).includes(section)) throw new Error('More evidence is needed.');
          j.attempt=0;
        }
      } else {j.row++;j.section=0;j.attempt=0;}
    } catch (error) {
      this.log((category || section?.label || 'Research')+': '+error.message);
      if (category) {j.category++;j.failures++;}
      else if (++j.attempt>=2) {j.section++;j.attempt=0;j.failures++;}
      if ([400,401,403,428].includes(error.status)) {j.active=false;this.log('Research stopped. '+error.message);}
    }
    j.stopping=this.current().stopping;
    this.save(j);
    if (j.active) await this.ctx.storage.setAlarm(Date.now());
  }
}
