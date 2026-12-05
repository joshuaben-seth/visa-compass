import {countryLabel as countryName} from './countries.ts';
import {missingFields,unfinishedSections} from '../src/research-sections.ts';
import {icon,sidePanel,escape,field,searchablePicker,submit,control} from './ui.ts';
import {factGroups} from '../src/pathway-facts.ts';

let currentJob, pollTimer, starting=false;
const labels=Object.fromEntries(factGroups.flatMap(([,fields])=>fields.map(([key,label])=>[key,label])));
let state, storageKey, running=false, stopping=false, activeId=null;


function displayStatus(message) {
  // Older tabs may have stored a progress sentence containing a country code.
  return message.replace(/Some searches need another attempt\. .+$/, 'Some searches could not be read. Run research again to retry.').replace(/^(Searching )([A-Z]{2})(?= for )|^((?:Research paused\. )?\d+ pathways awaiting review for )([A-Z]{2})(?=\.)/,
    (_, searching, searchCode, reviewing, reviewCode) => (searching || reviewing) + countryName(searchCode || reviewCode));
}

function persist() {
  try { sessionStorage.setItem(storageKey,JSON.stringify(state)); }
  catch { state.status='Browser storage is full. Keep this page open while reviewing.'; }
}

export function researchPage(userId,config,countryPicker,job) {

  const key='vc-research-'+userId;
  if (key!==storageKey || !state) {
    storageKey=key;
    try { state=JSON.parse(sessionStorage.getItem(key)); } catch { state=null; }
    state ||= {routes:[],completed:[],country:'',model:'',status:''};
  }
  if (!job && /^(Checking|Retrying|Searching) /.test(state.status || '')) {
    state.status='Previous research was interrupted. Your saved pathways are ready to resume.';
    persist();
  }
  applyJob(job);
  activeId=null;
  const available=new Set(config.models.map(m=>m.id));
  const selected=[running && currentJob.model,config.preferred || state.model,'anthropic/claude-opus-4.8','openai/gpt-5.5'].find(id=>available.has(id)) || config.models[0]?.id;
  const modelPicker = searchablePicker('research-model',config.models.map(m=>[m.id,m.name]),[selected],{
    placeholder:config.models.length ? 'Choose a model' : 'No models available',noun:'models'
  });
  const progress=state.status || 'Choose a destination and a model to search official immigration sources.';
  return `<section class="panel flow"><h2>AI pathway research</h2>
    <form id="research-run" class="flow"><div class="fields">
    ${field('Country','research-country',countryPicker(running ? currentJob.country : state.selectedCountry ?? state.country))}
    ${field('OpenRouter model','research-model',modelPicker)}</div>
    ${config.configured ? `<div class="research-actions">${control(running?'Research in progress':'Research pathways',running?'disabled':'','','submit')}
      ${control('Stop after request','data-action="stop-research" '+(running?'':'hidden')+(stopping?' disabled':''),'button-outline')}</div>` : '<p>'+escape(config.error || 'Set OPENROUTER_API_KEY on the server to enable live research.')+'</p>'}</form>
    ${sidePanel(`<strong>Activity</strong> <span id="research-status">${escape(displayStatus(progress))}</span><small id="research-elapsed"></small>`,`
      <ol role="log" aria-label="Research activity" id="research-events">${(state.activity || []).map(eventRow).join('')}</ol>
    `,`id="research-activity" data-title="Research activity" ${state.activity?.length || state.status?'':'hidden'}`)}</section>
    <section class="flow actions"><h2>Review pathways</h2><p class="muted">Confidence scores are model estimates. Check the linked evidence before saving. Edits are kept in this browser tab.</p>
    <div id="research-list" tabindex="-1">${list()}</div></section>`;
}

function badge(route) {
  const remaining=unfinishedSections(route);
  const ready=!remaining.length;
  return `<span class="research-badge ${ready?'ready':'pending'}">${icon(ready?'success':'warning')}${ready?'Ready for review':remaining.length+(remaining.length===1?' section':' sections')+' to check'}</span>`;
}
function list() {
  return state.routes.map(r=>sidePanel(`<span class="research-label">${escape(r.values.title)} · ${escape(countryName(r.country))}</span> ${badge(r)}`,`
    <div class="research-content"></div>`,`class="research-route" data-route="${escape(r.key)}"`,running)).join('') || '<p>No pathways awaiting review.</p>';
}
const clock = new Intl.DateTimeFormat(undefined,{hour:'2-digit',minute:'2-digit',second:'2-digit'});
function eventRow(entry) {
  return `<li><time datetime="${new Date(entry.at).toISOString()}">${clock.format(entry.at)}</time><span>${escape(entry.message)}</span></li>`;
}
function applyJob(job) {
  currentJob=job;
  running=Boolean(job?.active);
  stopping=running && job.stopping;
  if (!job || !running && state.received===job.id) return;
  state.activity=job.activity;
  state.status=job.activity.at(-1)?.message || '';
  if (!running && job.routes) {
    const updates=new Map(job.routes.map(route=>[route.key,route]));
    state.routes=state.routes.map(route=>{
      const updated=updates.get(route.key);
      updates.delete(route.key);
      return updated || route;
    }).concat([...updates.values()]);
    if (!job.candidateKey) {
      state.completed=job.completed;state.country=job.country;state.model=job.model;
    }
    state.received=job.id;
  }
  persist();
}
function paintJob() {
  const form=document.querySelector<HTMLFormElement>('#research-run');
  if (!form) return;
  const start=form.querySelector<HTMLButtonElement>('[type=submit]');
  if (start) {
    start.disabled=running || starting;
    if (start.disabled) start.setAttribute('aria-busy','true');
    else start.removeAttribute('aria-busy');
    start.textContent=running?'Research in progress':'Research pathways';
  }
  const stop=form.querySelector<HTMLButtonElement>('[data-action="stop-research"]');
  if (stop) {stop.hidden=!running;stop.disabled=stopping;}
  const timeline=document.querySelector<HTMLElement>('#research-activity');
  timeline.hidden=!state.status && !state.activity?.length;
  timeline.querySelector<HTMLElement>('#research-status').textContent=state.status;
  timeline.querySelector<HTMLElement>('#research-elapsed').textContent=running?Math.max(0,Math.floor((Date.now()-currentJob.started)/1000))+'s elapsed':'';
  const events=timeline.querySelector('ol');
  const scroll=events.closest<HTMLElement>('.sheet-body');
  const follow=scroll.scrollHeight-scroll.clientHeight-scroll.scrollTop<12;
  events.innerHTML=(state.activity || []).map(eventRow).join('');
  if (follow) scroll.scrollTop=scroll.scrollHeight;
}
function watchJob(api) {
  clearTimeout(pollTimer);
  if (!running) return;
  const id=currentJob.id,key=storageKey;
  pollTimer=setTimeout(async()=>{
    try {
      const job=await api('/admin/research/job');
      if (storageKey!==key || currentJob?.id!==id) return;
      applyJob(job);paintJob();
      if (!running) refreshList();
    } catch {
      const status=document.querySelector<HTMLElement>('#research-status');
      if (status) status.textContent='Reconnecting to the research job…';
    }
    if (storageKey===key) watchJob(api);
  },2000);
}
function refreshList() {
  const host=document.querySelector<HTMLElement>('#research-list');
  if (host) host.innerHTML=list();
  activeId=null;
}
export function rememberResearchCountry(country) {
  state.selectedCountry=country;
  persist();
}
export async function stopResearch(api) {
  if (!running || stopping) return;
  const job=await api('/admin/research/job',{method:'PATCH',data:{id:currentJob.id}});
  applyJob(job);paintJob();watchJob(api);
  if (!running) refreshList();
}
export async function runResearch(api,country,model,candidateKey?:string) {
  if (running || starting) return;
  const candidate=state.routes.find(r=>r.key===candidateKey);
  if (candidateKey && !candidate) return;
  if (candidate) country=candidate.country;
  if (!country || !model) throw new Error('Choose a country and an OpenRouter model.');
  starting=true;paintJob();
  try {
    const routes=candidate?[candidate]:state.routes.filter(r=>r.country===country);
    const completed=state.country===country && state.model===model ? state.completed : [];
    const job=await api('/admin/research/job',{method:'POST',data:{country,model,candidateKey,routes,completed}});
    applyJob(job);refreshList();watchJob(api);
  } finally { starting=false;paintJob(); }
}

export function mountResearchList(editor,api) {
  const host=document.querySelector<HTMLElement>('#research-list');
  if (!host) return;
  paintJob();watchJob(api);
  host.addEventListener('panel-opening',e=>{
    const detail=e.target as HTMLElement;
    if (!detail.matches('.research-route')) return;
    if (running) {e.preventDefault();return;}
    if (activeId===detail.dataset.route) return;
    host.querySelector<HTMLElement>('.research-content:not(:empty)')?.replaceChildren();
    const content=detail.querySelector<HTMLElement>('.research-content');
    const r=state.routes.find(row=>row.key===detail.dataset.route);
    activeId=r.key;
    const remaining=unfinishedSections(r);
    const gaps=remaining.map(section=>{
      const missing=missingFields(r,section).map(key=>labels[key] || ({reviewed_on:'review date',requirements:'checklist items'}[key] || key));
      return '<li>'+escape(section.label)+(missing.length?' <small>('+escape(missing.join(', '))+')</small>':'')+'</li>';
    }).join('');
    content.innerHTML=`${remaining.length ? '<h3>Still to check</h3><ul>'+gaps+'</ul>'+control('Research missing sections',`data-retry-route="${escape(r.key)}"`,'button-outline') : ''}${evidenceDetails(r)}
      ${editor(r.values,true)}${control('Drop candidate',`data-drop-route="${r.key}"`,'button-danger')}`;
    for (const [field,proof] of Object.entries<{confidence:number;source:string;original:string;reason:string}>(r.proofs)) {
      const element=content.querySelector('[name="'+CSS.escape(field)+'"]');
      const container=element?.closest<HTMLElement>('.field');
      if (container) container.insertAdjacentHTML('beforeend',`<small>Original AI estimate ${proof.confidence}% · <a href="${escape(proof.source)}" target="_blank" rel="noopener noreferrer">Evidence</a></small>`);
    }
  },true);
}
export function evidenceDetails(r) {
  if (!r) return '';
  const evidence=Object.entries<{confidence:number;source:string;original:string;reason:string}>(r.proofs).map(([key,proof])=>{
    const label=(key==='source_published_on'?'Official publication date':labels[key]) || r.values?.requirements?.find(step=>step.id===key)?.label || key;
    return `<li><strong>${escape(label)}</strong> · ${proof.confidence}% · <a href="${escape(proof.source)}" target="_blank" rel="noopener noreferrer">Source</a>
      <p>${escape(proof.original)}</p><small>${escape(proof.reason)}</small></li>`;
  }).join('');
  return sidePanel(`Original AI evidence and confidence`,`<p>Model: ${escape(r.model)}</p><ul class="files">${evidence}</ul>`);
}
export function candidateEvidence(key) {
  const r=state.routes.find(row=>row.key===key);
  return {model:r.model,proofs:r.proofs};
}
export function rememberResearch(form: HTMLFormElement,checklist) {
  if (!activeId || !form?.closest<HTMLElement>('.research-route')) return;
  const r=state.routes.find(row=>row.key===activeId);
  if (!r) return;
  const fields=new FormData(form);
  const data=Object.fromEntries(fields);
  r.values.passport_countries=fields.getAll('passport_countries');
  for (const key of ['title','country_code','category','summary','eligibility','fees','timing','source','reviewed_on']) r.values[key]=data[key] ?? '';
  r.values.facts=Object.fromEntries(Object.keys(labels).map(key=>[key,data[key] ?? '']));
  r.values.requirements=checklist; r.values.published=Boolean(data.published);
  r.pending=unfinishedSections(r).length>0;
  const trigger=form.closest<HTMLElement>('.research-route').querySelector<HTMLElement>('.panel-trigger');
  trigger.querySelector<HTMLElement>('.research-badge').outerHTML=badge(r);
  trigger.querySelector<HTMLElement>('.research-label').textContent=r.values.title+' · '+countryName(r.values.country_code);
  persist();
}
export function dropResearch(key) {
  const index=state.routes.findIndex(r=>r.key===key);
  state.routes=state.routes.filter(r=>r.key!==key);persist();refreshList();
  const host=document.querySelector<HTMLElement>('#research-list');
  const rows=host?.querySelectorAll<HTMLElement>('.panel-trigger');
  (rows?.[Math.min(index,rows.length-1)] || host)?.focus({preventScroll:true});
}
