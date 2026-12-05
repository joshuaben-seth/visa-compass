import {providersPage,matchPage,servicesPanel,saveVisaForm} from './visa-services.ts';
import {pathwayDirectory} from './pathway-directory.ts';
import {actionLogPage} from './admin-actions.ts';
import {registeredUserPage} from './registered-users.ts';
import {staffPages,canOpenPage} from '../src/staff-pages.ts';
import countryCatalog from '../src/countries.json';
import {screenView,quizStep} from './analytics.ts';
import type { ChecklistItem, DirectoryAdminRow, EditorPathway, PathwayCard, Session } from '../src/types.ts';
import type { DestinationPicker } from './pickers.ts';
import {portfolio,passportFileField} from './profile.ts';
import {LoadingRegions,PageContent} from './loading.ts';
import { skeleton } from './skeleton.ts';
import {tabs,revealTab,documentPreview} from './ui.ts';
import {supportDeskPage,supportPanel,saveSupportForm} from './application-support.ts';
import {mountLanguages} from './language.ts';
import {statisticsPage} from './statistics.ts';
import {researchPage,runResearch,stopResearch,mountResearchList,rememberResearchCountry,rememberResearch,dropResearch,evidenceDetails,candidateEvidence} from './research.ts';
import { factGroups } from '../src/pathway-facts.ts';
import { startAuthentication } from '@simplewebauthn/browser';

import { escape, icon, iconButton, button, control, submit, field, input, area, select, option, checkbox, searchField, fileField, dateField } from './ui.ts';
import { dialog, showDialog } from './modal.ts';
import './pickers.ts';
import {countryOptions as passportOptions,countryLabel,countryPicker} from "./countries.ts";
import { mountQuiz, insightsMarkup } from './quiz.ts';

const page = document.querySelector<HTMLElement>('#page');
const account = document.querySelector<HTMLAnchorElement>('#account a');
const toast = document.querySelector<HTMLElement>('#toast');
const categories = ['Study', 'Work', 'Visit', 'Residency', 'Citizenship'];
const idPattern = /^[a-z0-9-]{3,70}$/;
let session: Session = { user: null, google: false };
let pathways: PathwayCard[];
let renderId = 0;
const content = new PageContent(page);
let activeRegions: LoadingRegions;
let timer;
// Reserve the actual bottom bar height when labels wrap at larger text sizes.
const nav = document.querySelector<HTMLElement>('#navigation');
new ResizeObserver(() => {
  if (getComputedStyle(nav).position === 'fixed') {
    document.documentElement.style.setProperty('--nav-height', nav.offsetHeight + 'px');
  }
}).observe(nav);
document.addEventListener('error', event => {
  if (event.target instanceof HTMLImageElement && event.target.classList.contains('country-print')) {
    event.target.hidden = true;
  }
}, true);

for (const item of nav.querySelectorAll<HTMLElement>('[data-nav]')) item.insertAdjacentHTML('afterbegin', icon(item.dataset.nav));

document.querySelector<HTMLAnchorElement>('#mobile-back').innerHTML = icon('back');

const quizSeenKey = 'vc-welcome-quiz-v1';
let sawQuiz = false;
let quizOutcome = '';
try { sawQuiz = Boolean(localStorage.getItem(quizSeenKey)); } catch { /* Use tab state when storage is unavailable. */ }

const filters = { passport:'', countries: [], purpose: '', search: '' };

const date = value => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value));
const size = value => value < 1024 * 1024 ? Math.max(1, Math.round(value / 1024)) + ' KB' : (value / (1024 * 1024)).toFixed(1) + ' MB';
const link = (label, hash, variant = '') => `<a class="button ${variant}" href="#/${hash}">${label}</a>`;
const back = (label, hash = '') => `<a class="back" href="#/${hash}">${icon('back')}${label}</a>`;
const head = (title, subtitle = '') => `<div class="page-head"><h1>${title}</h1>${subtitle ? `<p class="muted">${subtitle}</p>` : ''}</div>`;
const panel = (content, css = '') => `<section class="panel ${css}">${content}</section>`;
const empty = (message, action = '') => panel(`<p>${message}</p>${action ? `<div class="actions">${action}</div>` : ''}`);
const source = pathway => !pathway.source ? '<p>Official guidance link awaiting verification.</p>' : `<a class="source" href="${escape(pathway.source)}" target="_blank" rel="noopener noreferrer">Read official guidance</a>`;

async function api<T = any>(path:string, { method = 'GET', data, file, tag }: {method?:string;data?:unknown;file?:File;tag?:string} = {}): Promise<T> {
  const options: RequestInit & {headers:Record<string,string>} = { method, headers: {} };
  if (data !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(data);
  }
  if (file) {
    options.headers['Content-Type'] = file.type || 'application/octet-stream';
    if (tag) options.headers['X-Document-Tag'] = tag;
    options.headers['X-Filename'] = encodeURIComponent(file.name);
    options.body = file;
  }
  const response = await fetch('/api' + path, options);
  const payload = await response.json() as T & {error?:string};
  if (!response.ok) throw Object.assign(new Error(payload.error || 'Something went wrong.'), payload, {httpStatus:response.status});
  return payload;
}

function announce(message, state = 'success') {
  clearTimeout(timer);
  const labels = { success: 'Success', warning: 'Warning', error: 'Error', info: 'Info' };
  toast.dataset.state = state;
  toast.innerHTML = icon(state);
  toast.append(labels[state] + ': ' + message);
  // A modal sits above the rest of the document, including the usual toast.
  (dialog.open ? dialog : document.activeElement?.closest<HTMLDialogElement>('dialog[open]') || document.body).append(toast);
  toast.hidden = false;
  timer = setTimeout(() => { toast.hidden = true; }, 4500);
}

async function busy(control, work) {
  if (control.disabled) return;
  control.disabled = true;
  control.setAttribute('aria-busy', 'true');
  try { await work(); }
  catch (error) { announce(error.message, 'error'); }
  finally {
    control.disabled = false;
    control.removeAttribute('aria-busy');
  }
}

function setHash(path) {
  const next = '#/' + path;
  if (location.hash === next) void render(false);
  else location.hash = next;
}


const notificationBell = document.querySelector<HTMLAnchorElement>('#notifications');
notificationBell.innerHTML = icon('notifications');
document.querySelector('#language-button').innerHTML = icon('language') + '<span>Language</span>';
let notificationVersion = 0;
let notificationOwner: string | undefined;
async function refreshNotifications() {
  const owner = session.user?.id;
  const version = ++notificationVersion;
  if (owner !== notificationOwner || !owner) notificationBell.hidden = true;
  notificationOwner = owner;
  if (!owner) return;
  const {unread} = await api('/notifications/count');
  if (version !== notificationVersion || owner !== session.user?.id) return;
  notificationBell.hidden = !unread;
  const label = unread + ' unread notification' + (unread === 1 ? '' : 's');
  notificationBell.setAttribute('aria-label',label);
  notificationBell.title = label;
}

function setNavigation(active) {
  for (const item of document.querySelectorAll<HTMLElement>('[data-nav]')) {
    if (item.dataset.nav === active) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  }
  document.querySelector<HTMLElement>('#admin-link').hidden = !staffPages.some(([key])=>canOpenPage(session.user,key));
  account.parentElement.hidden = Boolean(session.user);
  account.href = '#/sign-in';
  if (active === 'notifications') notificationBell.setAttribute('aria-current','page');
  else notificationBell.removeAttribute('aria-current');
}

const illustratedCountries = new Set(['CA', 'GB', 'DE', 'AU']);

function countryPrint(pathway, style, lazy = false) {
  const code = pathway.country_code;
  const custom = pathway.image_id;
  const fallback = !custom && !illustratedCountries.has(code);
  const src = custom ? '/pathway-images/'+encodeURIComponent(custom)+'.jpg' : fallback ? '/guide-mark.svg' : '/prints/'+code.toLowerCase()+'.webp';
  return `<img class="country-print ${style} ${fallback ? 'print-fallback' : ''}" src="${src}" width="768" height="512" alt="" ${lazy ? 'loading="lazy"' : ''}>`;
}

function entry(pathway, href, body, action, compact = false) {
  return `<article class="entry${compact ? ' entry-compact' : ''}"><a class="entry-link" href="${href}">
    <div class="entry-heading"><p class="country-name" title="${escape(pathway.country)}">${escape(countryLabel(pathway.country_code || pathway.country,pathway.country))}</p><span class="category">${escape(pathway.category)}</span></div>
    ${countryPrint(pathway, 'entry-print', true)}
    <h3>${escape(pathway.title)}</h3>${body}
    <span class="entry-action">${action}${icon('next')}</span></a></article>`;
}

function pathwayCard(pathway) {
  return entry(pathway, '#/pathway/' + pathway.id, `<p class="muted">${escape(pathway.summary)}</p>`, 'View pathway');
}

function pathwayHeading(pathway, withPrint = false) {
  return `<header class="pathway-heading"><div><p class="country-name" title="${escape(pathway.country)}">${escape(countryLabel(pathway.country_code || pathway.country,pathway.country))}</p>
    <h1>${escape(pathway.title)}</h1><p class="category">${escape(pathway.category)}</p></div>
    ${withPrint ? countryPrint(pathway, 'overview-print') : ''}</header>`;
}

function directoryHash() {
  const params = new URLSearchParams();
  for (const country of filters.countries) params.append('country', country);
  if (filters.purpose) params.set('purpose', filters.purpose);
  if (filters.passport) params.set('passport',filters.passport);
  if (filters.search) params.set('q', filters.search);
  return params.size ? '#/explore?' + params : '#/';
}

function updateResults() {
  const query = filters.search.trim().toLowerCase();
  const paths = pathways.filter(item => (!filters.purpose || item.category === filters.purpose)
    && (!filters.passport || item.passport_countries?.includes(filters.passport))
    && (!filters.countries.length || filters.countries.includes(item.country_code))
    && (!query || [item.title, item.country, item.summary, item.category].join(' ').toLowerCase().includes(query)));
  document.querySelector<HTMLElement>('#result-count').textContent = paths.length + (paths.length === 1 ? ' pathway' : ' pathways');
  document.querySelector<HTMLElement>('#clear-filters').hidden = !filters.passport && !filters.countries.length && !filters.purpose && !filters.search;
  document.querySelector<HTMLElement>('#results').innerHTML = paths.length ? paths.map(pathwayCard).join('') : empty('No pathways match these filters.');
  const count = Number(Boolean(filters.passport)) + Number(Boolean(filters.countries.length)) + Number(Boolean(filters.purpose));
  const trigger=page.querySelector<HTMLElement>('[data-action="directory-filters"]');
  trigger.setAttribute('aria-label',count ? 'Filters, '+count+' active' : 'Filters');
  trigger.toggleAttribute('data-active',Boolean(count));
  const clear=dialog.querySelector<HTMLElement>('[data-clear-directory]');
  if (clear) clear.hidden=!count && !filters.search;
  for (const select of document.querySelectorAll<HTMLSelectElement>('select[name="mobile-purpose"],select[name="purpose"]')) {
    if (select.value!==filters.purpose) {
      select.value=filters.purpose;
      select.dispatchEvent(new Event('change'));
    }
  }
  const done=dialog.querySelector('[data-filter-results]');
  if (done) done.textContent='Show '+paths.length+(paths.length===1?' pathway':' pathways');
  const hash = directoryHash();
  sessionStorage.setItem('vc-directory', hash);
  if (location.hash !== hash) history.replaceState(history.state, '', hash);
}

async function explore(mode, selection, params) {
  pathways = await api('/pathways');
  const countries = [...new Map(pathways.map(item => [item.country_code, item.country]))]
    .sort((a, b) => a[1].localeCompare(b[1]));
  const purposes = categories.filter(key => pathways.some(item => item.category === key));
  // Preserve links shared before destination and purpose became combined filters.
  const legacySelection = decodeURIComponent(selection || '');
  filters.countries = countries.filter(([code, name]) => params.getAll('country').includes(code)
    || (mode === 'destination' && legacySelection === name)).map(([code]) => code);
  const purpose = params.get('purpose') || (mode === 'purpose' ? legacySelection : '');
  filters.purpose = categories.includes(purpose) ? purpose : '';
  if (filters.purpose && !purposes.includes(filters.purpose)) purposes.push(filters.purpose);
  filters.passport = passportOptions.some(([code])=>code===params.get('passport')) ? params.get('passport') : '';
  filters.search = params.get('q') || '';
  const purposeOptions=[option('',filters.purpose,'All purposes'),...purposes.map(value=>option(value,filters.purpose))];
  return `<section id="directory" aria-labelledby="directory-title"><div class="directory-toolbar"><header class="directory-header">
    <h1 id="directory-title" tabindex="-1">Pathways</h1><div class="directory-actions row">
      <div class="directory-purpose"><span class="sk-label" id="mobile-purpose-label">Pathway purpose</span>${select('mobile-purpose',purposeOptions)}</div>
      ${iconButton('filters','Filters','data-action="directory-filters" aria-haspopup="dialog"')}
      <button class="text-action" type="button" data-action="quiz">Quick quiz</button>
      <button class="icon-button" type="button" data-action="pathway-search" aria-label="Search pathways" aria-controls="directory-search" aria-expanded="${Boolean(filters.search)}">${icon('search')}</button></div></header>
    <div id="directory-search" ${filters.search?'':'hidden'}>${searchField(filters.search, 'Search pathways')}</div></div>
    <div class="directory-filter-slot"><div class="directory-filters">
      ${field('Listed passport country','passport-filter',countryPicker('passport-filter',[['','All passports'],...passportOptions],[filters.passport],'All passports'))}
      ${field('Destination', 'destination', countryPicker('destination',countries,filters.countries,'All countries',true))}
      ${field('Purpose', 'purpose', select('purpose',purposeOptions))}
    </div></div><div class="filter-status"><p class="count" id="result-count" aria-live="polite"></p>
    <div class="row"><button type="button" id="clear-filters" hidden>Clear filters</button>
    </div></div><div class="entries" id="results"></div></section>`;
}

function lastDirectory() {
  const hash = sessionStorage.getItem('vc-directory');
  return hash?.startsWith('#/explore?') ? hash.slice(2) : '';
}

function pathwayFacts(facts = {}) {
  return factGroups.map(([group, fields]) => {
    const entries = fields.filter(([key,,type]) => type !== 'currency' && facts[key] != null);
    if (!entries.length) return '';
    return `<section><h3>${group}</h3><dl class="visa-facts">${entries.map(([key,label,type]) => {
      const value = type === 'money' ? facts[key.replace('_amount','_currency')] + ' ' + facts[key] : facts[key];
      return `<div><dt>${escape(label)}</dt><dd>${escape(value)}</dd></div>`;
    }).join('')}</dl></section>`;
  }).join('');
}

function costEstimate(pathway) {
  const variants=(pathway.variants || []).filter(v=>v.retail);
  const known=pathway.facts?.fee_amount;
  return '<section class="flow"><h3>Estimated costs</h3>'+(variants.length?variants.map(v=>{
    const r=v.retail;
    return '<p>'+escape(v.variant || 'Travel permission')+' · '+escape(r.currency+' '+r.price)+' published retail price'+
      (r.government!=null?' (government fee '+escape(r.currency+' '+r.government)+')':'')+'. Checked '+escape(v.checked.slice(0,10))+'.</p>';
  }).join(''):known!=null?'<p>Known application fee '+escape((pathway.facts.fee_currency || '')+' '+known)+'. Additional charges depend on your circumstances.</p>':'<p>The government fee or other required charges are unconfirmed. A total is unavailable.</p>')+
  (pathway.facts?.funds_amount!=null?'<p>Proof of funds is money you may need to show. It is excluded from the amount payable.</p>':'')+'</section>';
}
async function pathwayPage(id) {
  let result;
  try { result = await api('/pathways/'+id+'/open',{method:'POST'}); }
  catch (error) {
    if (error.gate==='signup') {
      sessionStorage.setItem('vc-return','pathway/'+id);
      return head(escape(error.title)) + signInPage('Create a free account to read this pathway.');
    }
    if (error.gate==='subscription') return offer(error,'pathway/'+id);
    throw error;
  }
  const {pathway,remaining} = result;
  if (!pathway) return empty('This pathway is unavailable.', link('Explore pathways', ''));
  return back('Explore pathways',escape(lastDirectory())) + pathwayHeading(pathway, true) + `<div data-review-summary="${pathway.id}">${reviewSummary(pathway.id)}</div>` + (remaining===null ? '' : '<p class="muted">' + remaining + (remaining===1?' pathway view':' pathway views') + (session.user?' available in your allowance.':' left before signup.') + '</p>')
    + `<div class="layout"><div class="stack">
    ${panel(`<div class="flow"><h2>Overview</h2><p>${escape(pathway.summary)}</p><h3>Eligibility to check</h3><p>${escape(pathway.eligibility)}</p>${pathway.passport_countries?.length ? '<p><strong>Listed passport countries</strong> '+escape(pathway.passport_countries.map(code=>countryLabel(code)).join(', '))+'</p>' : '<p>Eligible passport countries are unspecified.</p>'}</div>`)}
    ${panel(`<h2>Preparation checklist</h2><ul class="checklist">${pathway.requirements.map(item =>
      `<li><strong>${escape(item.label)}</strong><p class="muted">${escape(item.detail)}</p>${stepPassports(item)}${item.source?source({source:item.source}):''}</li>`).join('')}</ul>`)}</div>
    <div class="stack">${panel(`<div class="flow"><h3>Prepare your application</h3><p class="muted">Save these steps, add documents, and get updates for this pathway.</p>${pathway.informationOnly?'<p>Available for information until the source expires.</p>':control('Prepare application', `data-save="${pathway.id}"`)}</div>`)}
    ${panel(`<div class="flow"><h2>Pathway conditions</h2>${pathwayFacts(pathway.facts)}${costEstimate(pathway)}${pathway.fees ? `<p>${escape(pathway.fees)}</p>` : ''}${pathway.timing ? `<p>${escape(pathway.timing)}</p>` : ''}${source(pathway)}</div>`)}${validationPanel(pathway)}</div></div>`;
}

const reviewLabels={open:'Awaiting review',reviewing:'Review in progress',resolved:'Review completed',dismissed:'Request closed'};
const pendingReview=r=>r.state==='open' || r.state==='reviewing';
let reviews=[], reviewOwner, reviewETag, reviewVersion=0;
async function refreshReviews() {
  const owner=session.user?.id;
  const version=++reviewVersion;
  if (reviewOwner!==owner) {
    reviews=[];
    reviewETag=undefined;
  }
  reviewOwner=owner;
  let rows=[];
  if (owner) {
    const response=await fetch('/api/my-reviews',{headers:reviewETag ? {'If-None-Match':reviewETag} : {}});
    if (response.status===304) return;
    if (!response.ok) throw new Error('Could not load review updates.');
    rows=await response.json();
    if (version!==reviewVersion || owner!==session.user?.id) return;
    reviewETag=response.headers.get('ETag');
  }
  if (version!==reviewVersion || owner!==session.user?.id) return;
  const changed=JSON.stringify(reviews)!==JSON.stringify(rows);
  reviews=rows;
  if (!changed) return;
  const summary=document.querySelector<HTMLElement>('[data-review-summary]');
  if (summary) summary.innerHTML=reviewSummary(summary.dataset.reviewSummary);
  const section=document.querySelector<HTMLElement>('[data-review-pathway]');
  if (section) section.innerHTML=reviewStatus(section.dataset.reviewPathway);
  const emptyState=document.querySelector<HTMLElement>('#updates-empty');
  if (emptyState) emptyState.hidden=Boolean(rows.length);
  const inbox=document.querySelector<HTMLElement>('#my-reviews');
  if (inbox) inbox.innerHTML=reviewInbox();
}
function reviewSummary(id) {
  const r=latestReview(id);
  return r ? `<p class="notice"><a href="#/notifications">Your revalidation request</a> · ${reviewLabels[r.state]}</p>` : '';
}
function latestReview(id) {
  return reviews.find(r=>r.pathway_id===id && pendingReview(r)) || reviews.find(r=>r.pathway_id===id);
}
function reviewStatus(id) {
  const r=latestReview(id);
  return (r ? `<div class="flow"><strong>${reviewLabels[r.state]}</strong><small>Requested ${date(r.created_at)}</small>
    ${pendingReview(r)?'<p>You’ll receive a notification with the outcome.</p>':`<p>${date(r.closed_at)}</p>`}
    ${r.reply?`<p translate="no">${escape(r.reply)}</p>`:''}</div>`:'')+
    (!r || !pendingReview(r) ? control('Request revalidation',`data-revalidate="${id}"`,'button-outline'):'');
}
function validationPanel(pathway) {
  return panel(`<div class="flow"><h3>Source review</h3><p>Source last reviewed: ${date(pathway.reviewed_on)}</p>
    <div class="flow" data-review-pathway="${pathway.id}" aria-live="polite">${reviewStatus(pathway.id)}</div></div>`);
}
function reviewInbox() {
  if (!reviews.length) return '';
  return panel(`<h2>Your revalidation requests</h2><ul class="files">${reviews.map(r=>`<li class="flow">
    <div class="row between"><strong>${escape(r.title)}</strong><span class="badge">${reviewLabels[r.state]}</span></div>
    <small>${pendingReview(r)?'Requested':'Closed'} ${date(r.closed_at || r.created_at)}</small>
    ${r.reply?`<p translate="no">${escape(r.reply)}</p>`:''}
    <div class="row"><a href="#/pathway/${r.pathway_id}">View pathway</a>
    ${!pendingReview(r) && !r.seen ? control('Mark as read',`data-read-review="${r.id}"`,'text-action'):''}</div></li>`).join('')}</ul>`);
}
async function offer(error,intent) {
  const {price} = await api('/billing/status');
  const reading = intent.startsWith('pathway/');
  const heading = reading ? 'Want to explore another pathway?' :
    intent.startsWith('prepare/') ? 'Starting another application?' : 'Ready for the next step?';
  const nextView = error.nextView ? new Intl.DateTimeFormat(undefined,{
    month:'short',day:'numeric',hour:'numeric',minute:'2-digit'
  }).format(new Date(error.nextView)) : '';
  return `<section class="upgrade" data-trigger="${reading ? 'pathway_limit' : intent.startsWith('prepare/') ? 'application_limit' : 'refresh_limit'}">
    <header class="upgrade-intro"><h1>${heading}</h1>
      <p>${nextView ? `You’ve used your three free views for now. ${price ? 'You can read about ' + escape(error.title || 'this pathway') + ' with a subscription now, or come back for your next free view on ' : 'Your next free view is ready on '}${escape(nextView)}.` : escape(error.message)}</p></header>
    <div class="upgrade-plans">
      <section class="upgrade-plan upgrade-paid">
        <h2>Monthly subscription</h2>
        <p class="upgrade-benefits">Explore unlimited pathways and prepare multiple applications, each with its own checklist and documents.</p>
        ${price ? `<div class="upgrade-checkout"><p><strong>${escape(price.currency)} ${escape(price.amount)}</strong> / month</p>
          ${control('Subscribe and continue',`data-checkout="${escape(intent)}" data-price="${escape(price.id)}"`)}
          <small>Renews monthly until canceled.</small></div>` : '<p>Subscriptions will be available when pricing is published.</p>'}
      </section>
      <section class="upgrade-plan">
        <h2>Your free plan</h2>
        <dl><dt>Pathway details</dt><dd>Open 3 different pathways every 24 hours.</dd>
        <dt>Applications</dt><dd>Work on 1 application at a time.</dd></dl>
        ${nextView ? `<p class="upgrade-reset">Next free view <strong>${escape(nextView)}</strong></p>` : ''}
      </section>
    </div>
    ${reading ? back('Back to pathways',escape(lastDirectory())) : back('Back to Applications','plans')}
  </section>`;
}

const signedOut = action => empty('Sign in to ' + action + '.', link('Sign in', 'sign-in'));

function plansPage(regions:LoadingRegions) {
  const title = head('Applications', 'Track readiness for each pathway you’re preparing for.');
  if (!session.user) return title + signedOut('see and manage your applications');
  return title+regions.region('plans','Loading applications',async()=>{
    const plans = await api('/plans');
    if (!plans.length) return empty('Choose a pathway to start a preparation checklist.', link('Explore pathways', ''));
    return `<div class="entries">${plans.map(plan => {
      const total = plan.total;
      const action = !plan.published ? 'Removed from directory' : plan.latest > plan.snapshot.revision ? 'Checklist update available' : 'Continue preparing';
      return entry(plan.snapshot, '#/plan/' + plan.id, `<progress value="${plan.complete}" max="${total}" aria-label="Checklist progress"></progress>
        <p class="muted">${plan.complete} of ${total} steps complete</p>`, action, true);
    }).join('')}</div>`;
  });
}

function tagField(selected = '') {
  return field('Document type','tag',select('tag',[option('',selected,'No tag'),
    ...Object.entries(session.documentTags).map(([key,label])=>option(key,selected,label))]));
}

function fileRow(doc, vault = false) {
  const id = escape(doc.id);
  const preview = documentPreview(doc);
  const tag = session.documentTags?.[doc.tag];
  if (!vault) {
    const details = [size(doc.size),tag,doc.automatic && 'Matched from Documents'].filter(Boolean);
    return `<li>${preview}<p class="muted">${escape(details.join(' · '))}</p></li>`;
  }
  return `<li class="vault-row"><div class="vault-item"><div>${preview}<small>${size(doc.size)}</small></div>
    <span class="vault-tag">${escape(tag || 'No tag')}</span></div>
    <div class="vault-actions">${iconButton('edit','Edit tag for '+doc.name,`data-tag-file="${id}" data-tag="${escape(doc.tag)}"`)}
    ${iconButton('trash','Remove '+doc.name,`data-delete="${id}"`)}</div></li>`;
}

async function previewPdf(host: HTMLElement, bytes: ArrayBuffer, signal: AbortSignal) {
  const pdfjs=await import('/pdf.min.mjs');
  if (signal.aborted) return;
  pdfjs.GlobalWorkerOptions.workerSrc='/pdf.worker.min.mjs';
  const options={data:bytes,isEvalSupported:false,useWasm:false};
  const loading=pdfjs.getDocument(options);
  signal.addEventListener('abort',()=>{void loading.destroy();},{once:true});
  loading.onPassword=unlock=>{
    host.innerHTML=field('PDF password','pdf-password',input('pdf-password','','type="password" autocomplete="off"'))+control('Unlock PDF','data-unlock');
    const password=host.querySelector('input');
    host.querySelector<HTMLElement>('[data-unlock]').onclick=()=>unlock(password.value);
    password.focus();
  };
  const pdf=await loading.promise;
  if (signal.aborted) return;
  host.innerHTML=skeleton('document','Loading page')+'<canvas role="img"></canvas><div class="row">'+control('Previous page','data-prev','button-outline')+'<span aria-live="polite"></span>'+control('Next page','data-next','button-outline')+'</div>';
  const canvas=host.querySelector('canvas'),previous=host.querySelector<HTMLButtonElement>('[data-prev]'),next=host.querySelector<HTMLButtonElement>('[data-next]');
  let pageNumber=1;
  async function draw() {
    previous.disabled=next.disabled=true;
    const pending = host.querySelector<HTMLElement>('.sk-status');
    pending.hidden = false;
    canvas.hidden = true;
    host.setAttribute('aria-busy','true');
    const page=await pdf.getPage(pageNumber);
    if (signal.aborted) return;
    const unit=page.getViewport({scale:1});
    const viewport=page.getViewport({scale:Math.min(2000/unit.width,2800/unit.height)});
    canvas.width=Math.ceil(viewport.width);
    canvas.height=Math.ceil(viewport.height);
    const label='Page '+pageNumber+' of '+pdf.numPages;
    canvas.setAttribute('aria-label',label);
    host.querySelector<HTMLElement>('[aria-live]').textContent=label;
    await page.render({canvas,viewport}).promise;
    if (signal.aborted) return;
    pending.hidden = true;
    canvas.hidden = false;
    host.removeAttribute('aria-busy');
    previous.disabled=pageNumber===1;
    next.disabled=pageNumber===pdf.numPages;
  }
  function turn(amount) {
    pageNumber+=amount;
    draw().catch(()=>{if (!signal.aborted) { host.removeAttribute('aria-busy'); host.textContent='This PDF page could not be displayed.'; }});
  }
  previous.onclick=()=>turn(-1);
  next.onclick=()=>turn(1);
  await draw();
}

async function previewDocument(trigger) {
  const url=trigger.dataset.documentUrl;
  const name=trigger.querySelector('.document-label').textContent;
  showDialog(name,'<div class="document-preview" aria-busy="true">' + skeleton('document','Loading document') + '</div>',{
    size:'large',actions:`<a class="button button-outline" href="${url}" download>Download file</a>`
  });
  dialog.querySelector<HTMLElement>('#dialog-title').setAttribute('translate','no');
  const host=dialog.querySelector<HTMLElement>('.document-preview');
  const request=new AbortController();
  let objectURL;
  function closePreview() {
    if (dialog.open && host.isConnected) return;
    dialog.removeEventListener('close',closePreview);
    request.abort();
    host.replaceChildren();
    if (objectURL) URL.revokeObjectURL(objectURL);
  }
  dialog.addEventListener('close',closePreview);
  try {
    const type=trigger.dataset.mime;
    if (!['image/jpeg','image/png','application/pdf'].includes(type)) throw new Error();
    const response=await fetch(url,{signal:request.signal});
    if (!response.ok) throw new Error();
    const bytes=await response.arrayBuffer();
    if (!dialog.open || !host.isConnected) return;
    if (type==='application/pdf') {
      await previewPdf(host,bytes,request.signal);
      return;
    }
    objectURL=URL.createObjectURL(new Blob([bytes],{type}));
    const viewer=document.createElement('img');
    viewer.alt='Uploaded document';
    viewer.src=objectURL;
    await viewer.decode();
    if (!request.signal.aborted) host.replaceChildren(viewer);
  } catch {
    if (!request.signal.aborted) host.textContent='Could not open this document. You can try again or download the file.';
  } finally {host.removeAttribute('aria-busy');}
}

async function planPage(id) {
  if (!session.user) return head('Application') + signedOut('open your checklist');
  const [plan,services] = await Promise.all([api('/plans/'+id+'?include=support'),api('/plans/'+id+'/services')]);
  const {support} = plan;
  const { pathway, documents, completed, latest, editable } = plan;
  const change = !latest.published ? '<p class="notice warning">' + icon('warning') + '<strong>Warning.</strong> This pathway was removed from the directory. Check the official source before using this saved checklist.</p>'
    : editable && latest.revision > pathway.revision ? `<div class="notice flow"><p><strong>Update.</strong> A new checklist is available. Completed steps carry over if their details match.</p>${button('Apply checklist update', 'refresh-plan')}</div>` : '';
  const taskList = pathway.requirements.map(item => {
    const files = documents.filter(doc => doc.item_id === item.id);
    const note = plan.notes?.[item.id];
    const actions = editable ? `<div class="task-tools">
      ${item.document ? control('Add document',`data-file="${item.id}" data-tag="${escape(item.documentTag)}"`,'text-action') : ''}
      ${control(note ? 'Edit note' : 'Add note',`data-note="${item.id}"`,'text-action')}</div>` : '';
    return `<li><div class="task-heading"><label class="check-title">${checkbox(`data-check="${item.id}" ${editable ? '' : 'disabled'}`, completed.includes(item.id))}<span>${escape(item.label)}</span></label>${actions}</div>
      <div class="task-content"><p class="muted">${escape(item.detail)}</p>${stepPassports(item)}
      ${files.length ? `<ul class="files">${files.map(doc => fileRow(doc)).join('')}</ul>` : ''}
      ${note ? `<p class="step-note"><strong>Your note</strong><br><span class="note-text">${escape(note)}</span></p>` : ''}</div></li>`;
  }).join('');
  return back('Applications', 'plans') + pathwayHeading(pathway)
    + `<div class="layout"><div class="stack">${!editable ? panel(plan.canChoose ? button('Choose as editable application','choose-application') : '<p>This application is read-only.</p>') : ''}${change}${panel(`<h2>Application checklist</h2>${pathway.application_passport ? '<p>Applying with a passport from '+escape(countryLabel(pathway.application_passport))+'.</p>' : ''}${taskList ? '<ul class="checklist tasks">'+taskList+'</ul>' : '<p>No preparation steps are listed for this passport.</p>'}`)}</div>
    <div class="stack">${panel(`<section class="application-notes flow"><h3>Application notes</h3>
      ${plan.note ? `<p class="note-text">${escape(plan.note)}</p>` : '<p class="muted">Keep dates, questions and reminders for this application here.</p>'}
      ${editable ? control(plan.note ? 'Edit application notes' : 'Add application notes','data-application-note','text-action') : ''}</section>`)}
    ${panel(`<div class="flow"><h3>Application readiness</h3><progress aria-label="Checklist progress" value="${completed.length}" max="${pathway.requirements.length || 1}"></progress><p>${completed.length} of ${pathway.requirements.length} steps complete</p>${source(pathway)}${control('Delete application',`data-remove-plan="${id}" data-title="${escape(pathway.title)}"`,'button-danger')}</div>`)}
    ${servicesPanel(services,documents,pathway.application_passport)}${supportPanel(support,documents)}</div></div>`;
}

function documentsPage(regions:LoadingRegions) {
  const title = head('Documents', 'Your saved files. Tag a file to use it automatically on matching checklist steps.');
  if (!session.user) return title + signedOut('access your documents');
  return title+regions.region('documents','Loading saved documents',async()=>{
    const documents = await api('/documents');
    return (documents.length ? panel(`<ul class="files">${documents.map(doc => fileRow(doc, true)).join('')}</ul>`)
      : empty('Add a file to a document step in one of your applications.', link('Open Applications', 'plans')));
  });
}

function updatesPage(regions:LoadingRegions) {
  const title = head('Notifications', 'Review outcomes and changes to your saved pathways.');
  if (!session.user) return title + signedOut('see updates for your saved pathways');
  return title+'<div id="my-reviews">'+reviewInbox()+'</div>'+regions.region('updates','Loading pathway updates',async()=>{
    const updates = await api('/updates');
    return (updates.length ? `<div class="stack">${updates.map(update => panel(`<div class="flow">
      <div class="row between"><h3>${escape(update.title)}</h3>${update.seen ? '' : '<span class="badge">Unread</span>'}</div>
      <p class="muted">${date(update.created_at)}</p><p>${escape(update.note)}</p>
      <div class="row">${link('Continue preparing', 'plan/' + update.plan_id, 'button-outline')}
      ${update.seen ? '' : control('Mark as read', `data-seen="${update.id}"`, 'button-outline')}</div></div>`)).join('')}</div>`
      : `<div id="updates-empty" ${reviews.length?'hidden':''}>${empty('Your review results and saved pathway updates appear here.', link('Explore pathways', '', 'button-outline'))}</div>`);
  });
}

function signInPage(title='Sign in', description='Read three pathways every 24 hours and prepare one application for free.') {
  return `<div class="sign-in">${head(title,description)}
    ${panel(`<div class="flow">${location.search.includes('auth=google-failed') ? '<p role="alert">Google sign-in did not complete. Try again or use email.</p>':''}
    ${session.email ? `<form id="email-start" class="flow">${field('Email address','email',input('email','','type="email" autocomplete="email" required maxlength="254"'))}
    ${submit('Continue with email')}</form>` : ''}
    ${session.email && session.google ? '<div class="sign-in-divider">or</div>' : ''}
    ${session.google ? `<a class="google-sign-in" href="/api/auth/google">
      <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true">
        <path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.6c3.9-3.6 6.1-8.8 6.1-15z"/>
        <path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.9l-6.6-5.1c-1.8 1.2-4.1 1.9-6.9 1.9-5.3 0-9.8-3.6-11.4-8.4H5.8v5.3A20 20 0 0 0 24 44z"/>
        <path fill="#FBBC05" d="M12.6 27.5a12 12 0 0 1 0-7.1v-5.2H5.8a20 20 0 0 0 0 17.6z"/>
        <path fill="#EA4335" d="M24 12c3 0 5.6 1 7.6 3l5.7-5.7A19 19 0 0 0 24 4 20 20 0 0 0 5.8 15.2l6.8 5.2C14.2 15.6 18.7 12 24 12z"/>
      </svg><span>Sign in with Google</span></a>` : ''}
    ${!session.email && !session.google ? '<p>Sign-in is currently unavailable.</p>' : ''}
    ${session.legacy ? link('Recover an existing account','recover','button-outline') : ''}</div>`)}</div>`;
}

function profilePage(regions:LoadingRegions) {
  if (!session.user) { sessionStorage.setItem('vc-return','profile'); return signInPage('Sign in to see your profile'); }
  if (!session.user.email) return signInPage('Link a verified email to your account');
  const email=session.user.email;
  return '<div class="profile-page">'+regions.region('portfolio','Loading profile and applications',async()=>{
    const [profile,plans]=await Promise.all([api('/profile'),api('/plans')]);
    return portfolio(profile,plans,countryCatalog,email);
  })+regions.region('matches','Loading pathway matches',async()=>matchPage(await api('/profile/matches')))+regions.region('subscription','Loading account status',async()=>{
    const state=await api('/billing/status');
    return panel(`<div class="flow"><h2>Account</h2><p>${state.paid?'Monthly subscriber':'Free account'}</p>
    <div class="row">${state.canManage?button('Manage subscription','billing-portal'):''}
    ${staffPages.some(([key])=>canOpenPage(session.user,key))?link('Open backoffice','admin','button-outline'):''}${button('Sign out','sign-out','button-outline')}</div></div>`);
  })+'</div>';
}

async function resume(intent?: string) {
  if (!session.user) return setHash('sign-in');
  const saved = intent || sessionStorage.getItem('vc-return') || 'plans';
  sessionStorage.removeItem('vc-return');
  if (saved.startsWith('prepare/')) return savePathway(saved.slice(8));
  if (saved.startsWith('refresh/')) {
    const id=saved.slice(8);
    return refreshApplication(id);
  }
  setHash(saved);
}

async function billingReturn(id) {
  if (!session.user) {
    sessionStorage.setItem('vc-return','billing-return/'+id);
    return signInPage();
  }
  const state = await api('/billing/status?order='+encodeURIComponent(id));
  if (state.order?.paid_until>Date.now()) { await resume(state.order.intent); return ''; }
  if (!state.order || state.order.state==='expired') return head('Checkout unavailable')+link('Open Applications','plans');
  const hash = location.hash;
  setTimeout(()=>{if(location.hash===hash) void render(false);},3000);
  return head('Confirming payment','Your application will open when Bachs confirms the payment.')+link('Open Applications','plans','button-outline');
}

async function billingSettings() {
  const prices = await api('/admin/billing/prices');
  const marketName = code => code === '*' ? 'Global default' : countryLabel(code);
  const list = prices.length ? `<ul class="files">${prices.map(p =>
    `<li class="row between"><strong>${escape(marketName(p.country))}</strong><span>${escape(p.currency)} ${escape(p.amount)} / month</span></li>`).join('')}</ul>`
    : '<p class="muted">No monthly prices published yet.</p>';
  return panel(`<div class="flow"><div class="row between"><h2>Monthly prices</h2>
    <div class="row">${prices.length ? button('Preview price','preview-market','button-outline') : ''}
    ${control('Set price', `data-action="set-price" data-first="${!prices.length}"`)}</div></div>${list}</div>`);
}

function billingCurrency(regional) {
  const names = new Intl.DisplayNames('en', { type: 'currency' });
  const codes = regional ? Intl.supportedValuesOf('currency') : ['USD'];
  return select('currency', codes.map(code => option(code, 'USD', code + ' · ' + names.of(code))));
}

function priceDialog(firstPrice) {
  showDialog('Set monthly price', `
    ${field('Applies to','price-scope',select('price-scope',[
      option('global','global','Global default'),
      ...(firstPrice ? [] : [option('markets','global','Selected countries')])
    ]))}
    <div id="price-markets" hidden>${field('Countries','markets',countryPicker('markets',passportOptions,[],'Choose countries',true))}</div>
    ${field('Currency','currency','<div id="billing-currency">' + billingCurrency(false) + '</div>')}
    ${field('Monthly amount','amount',input('amount','','required inputmode="decimal"'))}`,
    {formId:'price-form',actions:submit('Publish price')});
}

function previewPriceDialog() {
  showDialog('Preview monthly price', field('Country','preview-country',countryPicker('preview-country',passportOptions,[passportOptions[0][0]],'Choose a country')) + '<output aria-live="polite"></output>',
    {formId:'preview-price',actions:submit('Preview price')});
}

function adminTabs(active) {
  const areas = staffPages.filter(([key])=>canOpenPage(session.user,key));
  return '<nav class="admin-tabs" aria-label="Backoffice sections">' + areas.map(([key, label]) =>
    `<a href="#/admin/${key}"${active === key ? ' aria-current="page"' : ''}>${label}</a>`).join('') + '</nav>';
}

async function adminPage(regions:LoadingRegions,section?: string, selectedId?:string, params = new URLSearchParams()) {
  if (session.user?.role !== 'admin') return staffAccessPage();
  if (section === 'countries') section = 'pathways';
  if (!section) section = staffPages.find(([key])=>canOpenPage(session.user,key))?.[0];

  if (!canOpenPage(session.user,['create','edit'].includes(section) ? 'pathways' : section)) return empty('You do not have access to this page.');
  if (section === 'research') {
    await modelPreferenceSave;
    const [config,job]=await Promise.all([api('/admin/research/models').catch(e=>({models:[],configured:false,error:e.message})),api('/admin/research/job')]);
    const countries=countryCatalog;
    return researchPage(session.user.id,config,code=>countryPicker('research-country',countries.map(c=>[c.code,c.name]),[code],'Choose a country'),job);
  }
  if (section === 'actions') return actionLogPage(regions,api,params);
  if (section === 'users') return registeredUserPage(regions,api,selectedId && decodeURIComponent(selectedId),params);
  if (section === 'providers') return providersPage(await api('/admin/providers'),params);
  if (section === 'support') return supportDeskPage(await api('/admin/support'));
  if (section === 'statistics') {
    return '<div class="statistics"><h1>User statistics</h1>'+regions.region('stats','Loading user statistics',async()=>statisticsPage(await api('/admin/statistics')))+'</div>';
  }
  if (section === 'insights') return head('Quiz insights')+regions.region('insights','Loading quiz responses',async()=>insightsMarkup(await api('/admin/welcome-quiz')));
  if (section === 'billing') return await billingSettings();
  if (section === 'validation') return panel('<h3>Revalidation requests</h3>'+regions.region('validation','Loading revalidation requests',adminValidation));
  if (section === 'team') return adminTeam(regions);
  if (section === 'create') {
    return adminEditor();
  }
  if (section === 'edit') {
    const unavailable=()=>empty('Pathway unavailable.',link('Back to pathways','admin/pathways'));
    if (!/^[a-z0-9-]{3,70}$/.test(selectedId ?? '')) return unavailable();
    try {
      const pathway=await api('/admin/pathways/'+selectedId);
      return pathway.archived ? unavailable() : adminEditor(pathway);
    } catch (error) {
      if (error.httpStatus===404) return unavailable();
      throw error;
    }
  }
  return panel(`<div class="flow"><div class="row between"><h3>Pathway directory</h3>${link('New pathway','admin/create')}</div>${regions.region('pathways','Loading pathways',async()=>{
    const adminPathways = await api<DirectoryAdminRow[]>('/admin/pathways?view=list');
    const directory=pathwayDirectory(adminPathways,session.user.id);
    filterAdminDirectory=()=>directory.update(page);
    return directory.html;
  })}</div>`);
}

let filterAdminDirectory:()=>void;

async function adminValidation() {
  const { requests } = await api('/admin/validation');
  const renderRequest = item => `<li class="flow"><div class="row between"><strong>${escape(item.title)} · ${escape(countryLabel(item.country))}</strong>
    <span class="badge">${reviewLabels[item.reviewing && item.state==='open'?'reviewing':item.state]}</span></div><div class="muted">${date(item.created_at)}</div>
    <p>${escape(item.reason || 'No reason provided.')}</p>${item.staff_note ? `<p class="muted">Staff note: ${escape(item.staff_note)}</p>` : ''}
    <div class="row"><a class="source" href="#/pathway/${item.pathway_id}">Open public pathway</a>
      ${control('Update status', `data-request="${item.id}" data-state="${item.reviewing && item.state==='open'?'reviewing':item.state}" data-note-value="${escape(item.staff_note)}" data-reply="${escape(item.reply)}"`, 'button-outline')}</div></li>`;
  return requests.length ? '<ul class="checklist">'+requests.map(renderRequest).join('')+'</ul>' : '<p>No requests yet.</p>';
}

function accessFields(pages: string[] = []) {
  return '<fieldset class="staff-grants"><legend>Page access</legend><div>'+staffPages.map(([key,label]) =>
    '<label class="row">'+checkbox(`name="pages" value="${key}"`,pages.includes(key))+' '+label+'</label>').join('')+'</div></fieldset>';
}

function adminTeam(regions:LoadingRegions) {
  if (!session.user.canManageTeam) {
    return panel('<h2>Team</h2>'+regions.region('staff','Loading team members',async()=>'<ul class="files">'+(await api('/admin/team')).map(admin=>'<li>'+escape(admin.email)+'</li>').join('')+'</ul>'));
  }
  function row(record, status: string, kind: 'team'|'invites') {
    const labels = staffPages.filter(([key])=>record.pages.includes(key)).map(([,label])=>label);
    const access = record.owner ? 'All pages' : labels.join(', ') || 'No pages assigned';
    const editable = !record.owner && (kind==='team' || status==='Pending');
    const email = escape(record.email);
    const action = kind==='team' ? 'Edit access' : 'Manage invitation';
    return `<li class="staff-row"><div><strong>${email}</strong><p class="muted">${status} · ${access}</p></div>
      ${editable ? control(action,`data-manage-staff="${kind}" data-id="${escape(record.id)}" data-email="${email}" data-pages="${escape(record.pages.join(','))}" aria-label="${action} for ${email}"`,'text-action') : ''}</li>`;
  }
  return `<div class="staff-directory stack">${panel(`<div class="row between"><h2>Staff members</h2>${button('Add administrator','add-staff')}</div>
    ${regions.region('staff','Loading staff members',async()=>'<ul class="staff-rows">'+(await api('/admin/team')).map(admin=>row(admin,admin.owner?'Owner':'Administrator','team')).join('')+'</ul>')}`)}
    ${panel(`<div class="row between"><h2>Invitations</h2>${button('Create invitation','invite-staff','button-outline')}</div>
      ${regions.region('invites','Loading invitations',async()=>{
        const {invites}=await api('/admin/invites');
        return invites.length ? '<ul class="staff-rows">'+invites.map(invite=>row(invite,invite.redeemed_by?'Accepted':invite.revoked?'Revoked':invite.expires_at<=Date.now()?'Expired':'Pending','invites')).join('')+'</ul>' : '<p class="muted">No invitations yet.</p>';})}`)}</div>`;
}

function staffAccessPage() {
  sessionStorage.setItem('vc-return','admin');
  if (session.user && !session.user.emailVerified) return signInPage('Verify your staff email','Sign in again to open the backoffice.');
  if (session.user) return head('Backoffice')+empty('This account does not have admin access.',button('Sign out','sign-out','button-outline'));
  return signInPage('Backoffice sign-in','Use your authorized staff email.');
}

function invitationPage(token) {
  if (!/^[a-f0-9]{64}$/.test(token || '')) return empty('Invalid invitation.');
  if (!session.user?.emailVerified) {
    sessionStorage.setItem('vc-return','invite/'+token);
    return signInPage('Accept your invitation','Sign in with the email address on your invitation.');
  }
  return head('Staff invitation')+panel(control('Accept invitation',`data-invite="${token}"`));
}

let checklist = [];
function stepPassports(item) {
  if (!item.passport_countries?.length) return '';
  return '<p class="muted">For passports from '+escape(item.passport_countries.map(code=>countryLabel(code)).join(', '))+'.</p>';
}

function checklistRows() {
  return checklist.length ? checklist.map(item => `<li class="row between"><div><strong>${escape(item.label)}</strong><p>${escape(item.detail)}</p>${stepPassports(item)}<small>${item.document ? escape(session.documentTags?.[item.documentTag] || 'Document needed') : 'No document needed'}</small></div>
    <div class="row">${control('Edit',`data-check-edit="${escape(item.id)}"`,'button-outline')}
    ${control('Remove',`data-check-remove="${escape(item.id)}"`,'button-outline')}</div></li>`).join('') : '<li>No checklist items yet.</li>';
}
function checklistDialog(item: Partial<ChecklistItem> = {}) {
  showDialog(item.id ? 'Edit checklist item' : 'Add checklist item',
    field('Item title','label',input('label',item.label,'required maxlength="100"')) +
    field('Applies to passport countries','step-passports',countryPicker('step-passports',passportOptions,item.passport_countries || [],'All pathway applicants',true),'','Leave blank when the step has no passport restriction.') +
    field('Instructions','detail',area('detail',item.detail,'required maxlength="500" rows="3"')) +
    `<label class="row">${checkbox('name="document"',item.document)} This step needs a document</label><div data-step-tag ${item.document ? '' : 'hidden'}>${tagField(Object.hasOwn(item,'documentTag') ? item.documentTag : item.id)}</div>`,
    {formId:'check-item-form',formAttrs:`data-id="${escape(item.id)}"`,actions:submit('Save item')});
}

function factFields(item, fields) {
  return fields.map(([key,label,type]) => {
    const value = item.facts?.[key] ?? '';
    const options = type === 'currency' ? Intl.supportedValuesOf('currency') : type;
    return field(label,key,Array.isArray(options) ? select(key,[option('',value,'Unspecified'),...options.map(v=>option(v,value))]) :
      input(key,value,`type="number" min="0" step="${type === 'integer' ? 1 : 'any'}"`));
  }).join('');
}

function adminEditor(item: Partial<EditorPathway> = {},research = false) {
  checklist = (item.requirements || []).map(step => ({...step}));
  const countryChoices = [...passportOptions];
  if (item.country_code && !countryChoices.some(([code])=>code===item.country_code)) countryChoices.push([item.country_code,item.country]);
  const sections: [string,string][] = [
    ['Details', `<div class="fields">
    ${field('Pathway title','title',input('title',item.title,'required maxlength="100"'),'field-full')}
    ${field('Country','country_code',countryPicker('country_code',countryChoices,[item.country_code],'Choose a country'))}
    ${field('Eligible passport countries','passport_countries',countryPicker('passport_countries',countryChoices,item.passport_countries || [],'Unspecified',true),'field-full','Select countries only when the official source lists the eligible passports. Leave blank when unspecified.')}
    ${field('Purpose','category',select('category',[option('',item.category,'Choose a purpose'),...categories.map(c=>option(c,item.category))]))}
    ${fileField({label:item.image_id ? 'Replace card image' : 'Card image',name:'card_image',required:false,accept:'image/jpeg,image/png,image/webp',hint:'Optional. Choose a landscape JPEG, PNG or WebP for the public pathway card.'})}
    ${item.image_id ? countryPrint(item,'editor-print') : ''}
    ${field('Summary','summary',area('summary',item.summary,'required maxlength="400" rows="3"'))}
    ${field('Eligibility and exceptions','eligibility',area('eligibility',item.eligibility,'required maxlength="1200" rows="3"'))}</div>`],
    ...factGroups.map(([group,fields],index): [string,string] => [group,`<div class="fields metric-fields">${factFields(item,fields)}
      ${index === 0 ? field('Fee notes and surcharges','fees',area('fees',item.fees,'maxlength="300" rows="2"'),'field-full') : ''}
      ${index === 1 ? field('Processing notes','timing',area('timing',item.timing,'maxlength="300" rows="2"'),'field-full') : ''}</div>`]),
    ['Checklist', `<div class="row between"><h2>Preparation checklist</h2>${button('Add checklist item','add-item','button-outline')}</div><ol id="requirements" class="files">${checklistRows()}</ol>`],
    ['Publication', `<div class="fields">${field('Official source','source',input('source',item.source,'required type="url" maxlength="600"'))}
    ${dateField('reviewed_on',item.reviewed_on ?? new Date().toISOString().slice(0,10))}
    ${item.id ? field('Update note for saved applications','note',area('note','','rows="2" maxlength="500"'),'field-full','Required when changing a published pathway.') : ''}
    <label class="row">${checkbox('name="published"',item.published)} Publish in directory</label></div>`]
  ];
  return `<div class="pathway-editor">${research ? '' : back('Back to pathways','admin/pathways')+head(item.id ? 'Edit pathway' : 'New pathway')}
    ${evidenceDetails(item.research)}<form class="flow" id="editor-form" data-id="${escape(item.id)}" data-revision="${escape(item.revision)}">
    ${tabs('pathway-sections','Pathway sections',sections)}
    <div class="row">${canOpenPage(session.user,'pathways') ? submit('Save pathway') : ''}${research ? '' : link('Cancel','admin/pathways','button-outline')}</div></form>
    ${item.id ? `<div class="actions row">${control('Mark reviewed today',`data-human="${item.id}"`,'button-outline')}${control('Archive pathway',`data-archive="${item.id}"`,'button-danger')}</div>` : ''}</div>`;
}

const policyCopy = {
  cookies: {title:'Cookie notice',paragraphs:[
    'VisaCompass uses a visitor cookie to remember your acknowledgments and free pathway views. Sign-in cookies keep you signed in and help verify your sign-in request.',
    'When analytics is enabled, your browser stores a random identifier so Mixpanel can connect visits with your account after sign-in.',
    'Your browser also remembers whether you finished or skipped the quiz. We record the version of each notice you accept and when you accept it.'
  ]},
  terms: {title:'Terms and conditions',paragraphs:[
    'VisaCompass helps you research visa pathways and organise your own applications. Check current requirements, fees and deadlines with the official authority before applying. You are responsible for submitting your application.',
    'Upload only files you have permission to store. A tagged file can appear on matching steps in your own applications. Adding a file or checking a step does not submit it to an immigration authority.',
    'Free accounts have usage limits. If you subscribe, the price shown at checkout renews monthly until you cancel. You can manage your subscription from your account.'
  ]}
};
const paragraphs = key => policyCopy[key].paragraphs.map(line=>`<p>${escape(line)}</p>`).join('');
const notice = document.querySelector<HTMLElement>('#policy-notice');
new ResizeObserver(() => {
  const height = notice.hidden ? 0 : notice.offsetHeight + 12;
  document.documentElement.style.setProperty('--notice-space',height+'px');
}).observe(notice);

function renderPolicyNotice() {
  const key = session.policies?.pending[0];
  const version = session.policies?.versions[key];
  if (!key) {
    notice.hidden = true;
    notice.replaceChildren();
    return;
  }
  const previous = notice.querySelector('form');
  if (previous?.dataset.policy === key && previous.dataset.version === version) return;
  const cookies = key === 'cookies';
  notice.innerHTML = `<form id="accept-policies" data-policy="${key}" data-version="${escape(version)}">
    <strong>${policyCopy[key].title}</strong>
    <p>${cookies ? 'We use cookies to keep you signed in and remember your free pathway views.' : 'Our terms cover pathway guidance, saved documents and subscriptions.'}</p>
    <div class="row">${submit(cookies ? 'Accept cookies' : 'Agree to terms')}<a href="#/${key}" target="_blank" rel="noopener" aria-label="Read ${policyCopy[key].title.toLowerCase()} (opens in a new tab)">Read ${cookies ? 'cookie notice' : 'terms'}</a></div>
  </form>`;
  notice.hidden = false;
}
function infoPage(path) {
  if (Object.hasOwn(policyCopy,path)) return `<div class="prose">${head(policyCopy[path].title)}${paragraphs(path)}</div>`;
  if (path === 'about') return `<div class="prose">${head('About VisaCompass')}
    <p>VisaCompass helps people discover, understand, and prepare for visa and immigration pathways around the world.</p>
    <p>Use it to explore destinations, choose a pathway, and build a step-by-step preparation plan.</p>
    <p>VisaCompass is a self-service companion. It does not act as an immigration agency or guarantee approvals. Always confirm current requirements with the official source.</p></div>`;
  return `<div class="prose">${head('Privacy')}
    <p>VisaCompass stores your profile, applications, and checklist progress in Cloudflare. Your profile can include your name, photo, passport countries and recently viewed pathways. Passport copies go into your private Documents vault and can be reused on matching checklist steps. Files are stored privately. When you request a document review, administrators can read the files you select and leave feedback. You can download or remove files from your account.</p>
    <p>We use Mixpanel to measure public screen visits, quiz steps, signup prompts, application progress and paid subscriptions. Events use a browser or account identifier. Quiz answers, document names and contents, notes and email addresses are excluded.</p>
    <p>The optional welcome quiz saves the answers you submit. Staff can see totals for each answer. Skipping the entire quiz discards that attempt.</p>
    <p>When you select a reading language, VisaCompass sends page text to its translation provider. Your notes, file contents and form entries are excluded. The browser remembers your language choice.</p>
    <p>VisaCompass uses verified email or Google for sign-in. Bachs processes subscription payments. Your country determines which published subscription price appears.</p></div>`;
}

function centerAdminTab() {
  const currentTab = page.querySelector<HTMLElement>('.admin-tabs [aria-current="page"]');
  if (currentTab) {
    const bar = currentTab.parentElement;
    bar.scrollLeft = currentTab.offsetLeft - bar.clientWidth / 2 + currentTab.offsetWidth / 2;
  }
}

function recordScreen(path:string,id:string) {
  if (path==='admin' || path==='invite') return screenView(session,'');
  const upgrade = page.querySelector<HTMLElement>('.upgrade');
  if (upgrade) return screenView(session,'upgrade',id,upgrade.dataset.trigger);
  if (page.querySelector('.sign-in')) {
    const trigger = path==='pathway' ? 'pathway_limit' : sessionStorage.getItem('vc-return')?.startsWith('prepare/') ? 'prepare_application' : '';
    return screenView(session,trigger?'sign_up':'sign_in',id,trigger);
  }
  if (page.querySelector('#welcome-quiz')) return screenView(session,'quiz');
  if (page.querySelector('#directory')) {
    screenView(session,'explore','','',quizOutcome);
    quizOutcome = '';
    return;
  }
  if (path==='pathway' && page.querySelector('[data-save]')) return screenView(session,'pathway',id);
  const screens = {plans:'applications',plan:'application',profile:'profile',account:'profile',register:'profile',
    'sign-in':'profile',documents:'documents',updates:'notifications',notifications:'notifications',
    'billing-return':'billing_return',recover:'recover',about:'about',privacy:'privacy',terms:'terms',cookies:'cookies'};
  screenView(session,Object.hasOwn(screens,path) ? screens[path] : 'unavailable',id);
}

async function showUpgrade(error,intent:string) {
  const current = renderId;
  const markup = await offer(error,intent);
  if (current!==renderId) return;
  content.paint(markup);
  recordScreen('',intent.split('/')[1]);
  window.scrollTo(0,0);
}

async function render(routeChanged = true, sessionFresh = false) {
  const current = ++renderId;
  const [route, query] = location.hash.replace(/^#\/?/, '').split('?');
  const [path, id, selection] = route.split('/');
  if (!['sign-in','register','account','recover','resume','invite','billing-return','admin','pathway'].includes(path)) sessionStorage.removeItem('vc-return');
  const active = { '': 'explore', quiz:'explore', pathway: 'explore', plan: 'plans', account:'profile', updates:'notifications', 'sign-in': 'profile', register: 'profile' }[path] ?? path;
  if (routeChanged && dialog.open) dialog.close();
  page.dataset.area = active;
  const navigation = ()=>{
    if (path!=='admin' || session.user?.role!=='admin' || ['create','edit'].includes(id)) return '';
    const section=id==='countries' ? 'pathways' : id || staffPages.find(([key])=>canOpenPage(session.user,key))?.[0];
    return adminTabs(section);
  };
  const viewKey = ()=>JSON.stringify([route,session.user?.id,session.user?.role,session.user?.canManageTeam,session.user?.staffPages]);
  content.begin(viewKey(),navigation());
  const regions = new LoadingRegions(()=>current===renderId);
  activeRegions=regions;
  const timer=setTimeout(()=>{ if (current!==renderId) return;
    const card=path==='pathway' && pathways?.find(p=>p.id===id);
    const heading=card ? pathwayHeading(card,true) : path==='plan' ? back('Applications','plans') :
      path==='admin' && id==='edit' ? back('Back to pathways','admin/pathways')+head('Edit pathway') :
      !path || path==='explore' ? head('Pathways') : '';
    content.waiting('Loading content',heading); },140);
  centerAdminTab();
  if (routeChanged) window.scrollTo(0, 0);
  setNavigation(active);
  if (['updates','notifications','pathway'].includes(path)) void refreshReviews().catch(()=>{});
  if (routeChanged || active==='notifications') void refreshNotifications().catch(()=>{});
  renderPolicyNotice();
  const mobileBack = document.querySelector<HTMLAnchorElement>('#mobile-back');
  mobileBack.hidden = !path || path === 'explore';
  const editingPathway = path === 'admin' && ['create','edit'].includes(id);
  mobileBack.href = editingPathway ? '#/admin/pathways' : path === 'plan' ? '#/plans' : '#/' + lastDirectory();
  mobileBack.setAttribute('aria-label', editingPathway ? 'Back to pathways' : path === 'plan' ? 'Back to Applications' : 'Back to Explore');
  try {
    let markup;
    if (['cookies','terms','privacy'].includes(path)) markup = infoPage(path);
    else if (!path || path === 'explore' || path === 'quiz') {
      if (!sawQuiz || path === 'quiz') {
        markup = '<section class="welcome-quiz" id="welcome-quiz"></section>';
      } else markup = await explore(id,selection,new URLSearchParams(query));
    }
    else if (path==='resume') { await resume(); return; }
    else if (path==='billing-return') markup = await billingReturn(id);
    else if (path==='recover') markup = head('Recover an existing account') + panel(`<form id="legacy-login" class="flow">${field('Previous username','handle',input('handle','','required'))}${submit('Verify existing account')}</form>`);
    else if (path === 'pathway' && idPattern.test(id ?? '')) markup = await pathwayPage(id);
    else if (path === 'plans') markup = plansPage(regions);
    else if (path === 'plan' && id && /^[0-9a-f-]{36}$/.test(id)) markup = await planPage(id);
    else if (path === 'documents') markup = documentsPage(regions);
    else if (path === 'updates' || path === 'notifications') markup = updatesPage(regions);
    else if (path === 'admin') {
      const fresh = sessionFresh ? session : await api<Session>('/session');
      if (current !== renderId) return;
      session = fresh;
      setNavigation(active);
      content.begin(viewKey(),navigation());
      markup = await adminPage(regions,id,selection,new URLSearchParams(query));
    }
    else if (path === 'invite') markup = invitationPage(id);
    else if (path === 'sign-in' || path === 'register') markup = session.user ? profilePage(regions) : signInPage();
    else if (path === 'account' || path === 'profile') markup = profilePage(regions);
    else if (path === 'about' || path === 'privacy') markup = infoPage(path);
    else markup = empty('This page is unavailable.', link('Explore pathways', ''));
    if (current !== renderId) return;
    const changed=content.paint(markup);
    await regions.fill(page);
    if (current!==renderId) return;
    recordScreen(path,id);
    centerAdminTab();
    if (changed && path==='admin' && page.querySelector('#research-list')) mountResearchList(adminEditor,api);
    const quiz = page.querySelector<HTMLElement>('#welcome-quiz');
    if (quiz && changed) {
      mountQuiz(quiz, ()=>api<PathwayCard[]>('/pathways'), async answers => {
        if (answers) {
          try { await api('/welcome-quiz', {method:'POST',data:answers}); }
          catch { announce('Your answers could not be saved. You can still use them to explore.', 'warning'); }
        }
        sawQuiz = true;
        try { localStorage.setItem(quizSeenKey,'1'); } catch { /* Tab state still records dismissal. */ }
        if (!quiz.isConnected) return;
        quizOutcome = answers ? 'completed' : 'skipped';
        if (answers?.purpose) filters.purpose = answers.purpose === 'unsure' ? '' : answers.purpose;
        if (answers?.countries.length) filters.countries = answers.countries.filter(code => code !== 'unsure');
        if (answers) filters.search = '';
        history.replaceState(history.state, '', directoryHash());
        await render(false);
        page.querySelector<HTMLInputElement>('#directory-title')?.focus({preventScroll:true});
      }, step=>quizStep(session,step));
    } else if (page.querySelector<HTMLElement>('#results')) updateResults();
  } catch (error) {
    if (current === renderId) content.paint(empty('<span class="error">'+icon('error')+'Error. '+escape(error.message)+'</span>',button('Try again','reload')));
  } finally {
    clearTimeout(timer);
  }
}

function chooseApplicationPassport(id, refresh, codes) {
  const choices = codes.length ? passportOptions.filter(([code])=>codes.includes(code)) : passportOptions;
  showDialog('Which passport will you use?',field('Passport country','application-passport',
    countryPicker('application-passport',choices,[],'Choose a passport country')),
    {formId:'application-passport-form',formAttrs:`data-id="${escape(id)}" data-refresh="${refresh}"`,actions:submit('Use this passport')});
}

async function refreshApplication(id,passport?: string) {
  try { await api('/plans/'+id+'/refresh',{method:'POST',data:{passport}}); }
  catch(error) {
    if (error.passportChoices) return chooseApplicationPassport(id,true,error.passportChoices);
    if (!error.gate) throw error;
    return showUpgrade(error,'refresh/'+id);
  }
  if (dialog.open) dialog.close();
  if (location.hash==='#/plan/'+id) await render(false);
  else setHash('plan/'+id);
  announce('Checklist updated.');
}

async function savePathway(id,passport?: string) {
  if (!session.user) {
    sessionStorage.setItem('vc-return','prepare/'+id);
    setHash('sign-in');
    return;
  }
  let result;
  try { result = await api('/plans', { method: 'POST', data: { pathwayId: id, passport } }); }
  catch (error) { if (error.passportChoices) return chooseApplicationPassport(id,false,error.passportChoices);
    if (!error.gate) throw error; await showUpgrade(error,'prepare/'+id); return; }
  if (dialog.open) dialog.close();
  setHash('plan/' + result.id);
}

const currentPlan = () => location.hash.split('/')[2];

document.addEventListener('click', event => {
  const target = (event.target as Element).closest('button');
  if (!target) return;
  if (target.dataset.retryRegion) return void activeRegions?.fill(page,target.dataset.retryRegion);
  if (target.dataset.previewFile) { void previewDocument(target); return; }
  const { action, save, file, seen, delete: remove } = target.dataset;
  const { revalidate, request, revoke, human, archive, restore } = target.dataset;
  if (target.dataset.readReview) return void busy(target,async()=>{
    await api('/my-reviews/'+target.dataset.readReview+'/seen',{method:'POST'});
    await Promise.all([refreshReviews(),refreshNotifications()]);
  });
  if (target.hasAttribute('data-edit-profile')) {
    showDialog('Edit profile',field('Your name','profile-name',input('profile-name',target.dataset.name,'required autocomplete="name" maxlength="80"'))
      +fileField({name:'profile-photo',label:'Profile photo',required:false,accept:'image/jpeg,image/png,image/webp',hint:'Optional. Choose a JPG, PNG or WebP image up to 12 MB.'}),
      {formId:'edit-profile',actions:submit('Save changes')});
    return;
  }
  if (target.hasAttribute('data-add-another') || target.dataset.attachPassport) {
    const code=target.dataset.attachPassport;
    showDialog(code ? 'Upload passport copy' : 'Add another passport',code ? passportFileField() : document.querySelector<HTMLTemplateElement>('#passport-fields').innerHTML,
      {formId:'add-passport',formAttrs:code ? `data-country="${escape(code)}"` : '',actions:submit('Save passport')});
    return;
  }
  if (target.dataset.removePassport) return void busy(target,async()=>{
    await api('/profile/passports/'+encodeURIComponent(target.dataset.removePassport),{method:'DELETE'});
    if (target.isConnected) await activeRegions.fill(page,'portfolio');
    announce('Passport removed from profile. Saved files stay in Documents.');
  });
  if (action==='stop-research') {void busy(target,()=>stopResearch(api));return;}
  if (target.dataset.retryRoute) {
    const researchForm=page.querySelector<HTMLFormElement>('#research-run');
    const model=new FormData(researchForm).get('research-model');
    void busy(target,async()=>{
      if (!model) throw new Error('Choose an OpenRouter model.');
      target.closest('dialog')?.close();
      await runResearch(api,null,model,target.dataset.retryRoute);
    });
    return;
  }
  if (target.dataset.dropRoute) {dropResearch(target.dataset.dropRoute);return;}
  if (target.dataset.removePlan) {
    showDialog('Delete this application?',`<p>Deleting ${escape(target.dataset.title)} removes your checklist, its notes and files used only here. Tagged files and files linked to another application stay in Documents.</p>`,{
      safeFocus:true,actions:control('Delete application',`data-confirm-plan="${target.dataset.removePlan}"`,'button-danger')
    });
    return;
  }
  if (target.dataset.confirmPlan) return void busy(target,async()=>{
    await api('/plans/'+target.dataset.confirmPlan,{method:'DELETE'});
    dialog.close(); setHash('plans'); announce('Application deleted.');
  });
  if (action === 'quiz') {
    const params = directoryHash().split('?')[1];
    setHash('quiz' + (params ? '?' + params : ''));
    return;
  }
  if (action === 'directory-filters') {
    const slot=page.querySelector('.directory-filter-slot');
    const fields=slot.querySelector('.directory-filters');
    const count=page.querySelector('#result-count').textContent;
    const clear=control('Clear filters','data-clear-directory '+(page.querySelector<HTMLElement>('#clear-filters').hidden?'hidden':''),'text-action');
    showDialog('Filters',button('Quick quiz','quiz','text-action'),{actions:clear+control('Show '+count,'data-close data-filter-results')});
    dialog.querySelector('.modal-body').prepend(fields);
    const viewport=matchMedia('(max-width: 767px)');
    const resize=()=>{ if (!viewport.matches && dialog.open) dialog.close(); };
    viewport.addEventListener('change',resize);
    dialog.addEventListener('close',()=>{
      slot.append(fields);
      viewport.removeEventListener('change',resize);
      if (!viewport.matches && slot.isConnected) fields.querySelector('button').focus({preventScroll:true});
    },{once:true});
    return;
  }
  if (action === 'pathway-search') {
    const search = document.querySelector<HTMLElement>('#directory-search');
    search.hidden = !search.hidden;
    target.setAttribute('aria-expanded', String(!search.hidden));
    if (!search.hidden) search.querySelector('input').focus();
    else {
      search.querySelector('input').value = '';
      filters.search = '';
      updateResults();
    }
    return;
  }
  if (target.id === 'clear-filters' || target.hasAttribute('data-clear-directory')) {
    const picker = document.querySelector<HTMLButtonElement>('#destination').closest<DestinationPicker>('destination-picker');
    picker.options.forEach(input => { if (input instanceof HTMLInputElement) input.checked = false; });
    picker.sync();
    const purpose = document.querySelector<HTMLSelectElement>('guide-select select[name="purpose"]');
    purpose.value = '';
    purpose.dispatchEvent(new Event('change'));
    document.querySelector<HTMLInputElement>('#search').value = '';
    document.querySelector<HTMLElement>('#directory-search').hidden = true;
    document.querySelector<HTMLElement>('[data-action="pathway-search"]').setAttribute('aria-expanded','false');
    const passportPicker = document.querySelector<HTMLButtonElement>('#passport-filter').closest<DestinationPicker>('destination-picker');
    passportPicker.selection.value = '';
    passportPicker.sync();
    Object.assign(filters, {passport:'',countries: [], purpose: '', search: ''});
    updateResults();
    (dialog.open ? dialog.querySelector<HTMLElement>('[data-filter-results]') : picker.trigger).focus({preventScroll:true});
    return;
  }
  if (action==='add-staff' || action==='invite-staff') {
    const invite = action==='invite-staff';
    const title = invite ? 'Create invitation' : 'Add administrator';
    showDialog(title,field('Email address','admin-email',input('admin-email','','required type="email" maxlength="254"'))+accessFields(),
      {formId:'add-admin',formAttrs:`data-invite-staff="${invite}"`,actions:submit(title)});
    return;
  }
  if (target.dataset.manageStaff) {
    const {manageStaff,id,email,pages} = target.dataset;
    const invite = manageStaff==='invites';
    const remove = invite ? control('Revoke invitation',`data-revoke="${escape(id)}"`,'text-action') :
      control('Remove administrator',`data-remove-admin="${escape(id)}" data-email="${escape(email)}"`,'text-action');
    showDialog(invite ? 'Manage invitation' : 'Edit page access',
      '<p><strong>'+escape(email)+'</strong></p>'+accessFields(pages.split(',')),
      {formId:'staff-grants',formAttrs:`data-page-access="${escape(id)}" data-kind="${manageStaff}"`,actions:remove+submit('Save access')});
    return;
  }
  if (target.dataset.removeAdmin) {
    const id = target.dataset.removeAdmin;
    showDialog('Remove admin access?', `<p>${escape(target.dataset.email)} will lose access to the backoffice.</p>`, {
      safeFocus:true, actions:control('Remove access',`data-confirm-admin="${id}"`,'button-danger')
    });
    return;
  }
  if (target.dataset.confirmAdmin) return void busy(target,async()=>{
    await api('/admin/team/'+target.dataset.confirmAdmin,{method:'DELETE'});
    dialog.close(); await render(false); announce('Admin access removed.');
  });
  if (target.dataset.checkout) return void busy(target,async()=>{
    const checkout=await api('/billing/checkout',{method:'POST',data:{intent:target.dataset.checkout,priceId:target.dataset.price}});
    location.assign(checkout.url);
  });
  if (target.dataset.invite) return void busy(target,async()=>{
    await api('/auth/invitation',{method:'POST',data:{token:target.dataset.invite}});
    session=await api('/session'); setHash('admin');
  });
  if (action==='choose-application') return void busy(target,async()=>{
    await api('/plans/'+currentPlan()+'/choose',{method:'POST'}); await render(false);
  });
  if (action==='billing-portal') return void busy(target,async()=>location.assign((await api('/billing/portal',{method:'POST'})).url));
  if (revalidate) {
    showDialog('Request revalidation', session.user
      ? `${field('What should we check? (optional)', 'reason', area('reason', '', 'maxlength="600" rows="3"'))}`
      : '<p>Sign in to request a fresh review of this pathway.</p>', {
        formId: session.user ? 'validation-request-form' : undefined, formAttrs: `data-pathway="${revalidate}"`,
        actions: session.user ? submit('Send request') : link('Sign in', 'sign-in')
      });
  } else if (request) showDialog('Update revalidation request', `
    ${field('Status', 'state', select('state', Object.entries(reviewLabels).map(([value,label])=>option(value,target.dataset.state,label))))}
    ${field('Reply visible to requester', 'reply', area('reply', target.dataset.reply,'maxlength="600" rows="3"'))}
    ${field('Internal staff note', 'staff-note', area('staff-note', target.dataset.noteValue, 'maxlength="600" rows="3"'))}
    `, {formId: 'request-status-form', formAttrs: `data-request="${request}"`, actions: submit('Save status')});
  else if (revoke) void busy(target, async () => {
    await api('/admin/invites/' + encodeURIComponent(revoke), { method: 'DELETE' });
    dialog.close();
    await activeRegions.fill(page,'invites');
    announce('Invitation revoked.');
  });
  else if (human || restore) void busy(target,async()=>{
    await api('/admin/pathways/'+(human || restore)+'/'+(human?'human-review':'restore'),{method:'POST'});
    pathways=undefined; await render(false);
  });
  else if (archive) showDialog('Archive pathway?', '<p>The pathway will be removed from the directory. Members can still access their saved applications.</p>',
    {size: 'small', safeFocus: true, actions: control('Archive pathway', `data-action="confirm-archive" data-id="${archive}"`, 'button-danger')});
  else if (action === 'confirm-archive') void busy(target, async () => {
    await api('/admin/pathways/' + target.dataset.id + '/archive', { method: 'POST' });
    pathways = undefined;
    dialog.close();
    setHash('admin/pathways');
    announce('Pathway archived.');
  });
  else if (save) void busy(target, () => savePathway(save));
  else if (target.dataset.note || target.hasAttribute('data-application-note')) {
    const item=target.dataset.note;
    const previous=target.closest(item ? 'li' : '.application-notes').querySelector<HTMLElement>('.note-text')?.textContent || '';
    showDialog(item ? 'Step note' : 'Application notes',field(item ? 'Note for this step' : 'Notes for this application','note',area('note',previous,'rows="5" maxlength="4000"'),'','Clear the text to remove your note.'),
      {formId:'step-note',formAttrs:item ? `data-item="${item}"` : '',actions:submit('Save note')});
  } else if (target.dataset.tagFile) {
    showDialog('Edit document type',tagField(target.dataset.tag),{formId:'edit-tag',formAttrs:`data-id="${target.dataset.tagFile}"`,actions:submit('Save tag')});
  } else if (file) void busy(target,async()=>{
    showDialog('Add a document', skeleton('form','Loading saved documents'));
    const pending = dialog.querySelector('.sk-status');
    let docs;
    try { docs = await api('/documents'); }
    catch (error) {
      if (dialog.open && pending.isConnected) pending.textContent = 'Could not load your saved documents.';
      throw error;
    }
    if (!dialog.open || !pending.isConnected || !target.isConnected) return;
    const attrs=`data-item="${file}"`;
    const uploadBody=fileField()+tagField(target.dataset.tag);
    if (!docs.length) return showDialog('Upload a document',uploadBody,{formId:'upload-form',formAttrs:attrs,actions:submit('Upload file')});
    showDialog('Add a document',`<form id="saved-file" ${attrs} class="flow">${field('Use a saved file','saved',select('saved',docs.map(doc=>option(doc.id,'',doc.name+(doc.tag ? ' · '+session.documentTags[doc.tag] : '')))))}${submit('Use saved file')}</form>
      <section class="flow"><h3>Upload a new file</h3><form id="upload-form" ${attrs} class="flow">${uploadBody}${submit('Upload file')}</form></section>`);
  }); else if (remove) {
    showDialog('Remove document?', '<p>The file will be deleted from Documents and every checklist that uses it.</p>',
      {size: 'small', safeFocus: true, actions: control('Remove file', `data-action="confirm-remove" data-id="${remove}"`, 'button-danger')});
  }
  else if (seen) void busy(target, async () => { await api('/updates/' + seen + '/seen', { method: 'POST' }); await render(false); });
  else if (action === 'reload') { pathways = undefined; void render(); }
  else if (action === 'set-price') priceDialog(target.dataset.first === 'true');
  else if (action === 'preview-market') previewPriceDialog();
  else if (target.dataset.checkEdit) checklistDialog(checklist.find(i=>i.id===target.dataset.checkEdit));
  else if (target.dataset.checkRemove) {
    checklist = checklist.filter(i=>i.id!==target.dataset.checkRemove);
    page.querySelector<HTMLElement>('#requirements').innerHTML = checklistRows();
    rememberResearch(page.querySelector<HTMLFormElement>('#editor-form'),checklist);
  } else if (action === 'add-item') {
    if (checklist.length >= 15) announce('A pathway can have up to 15 checklist items.','warning');
    else checklistDialog();
  }
  else if (action === 'confirm-remove') void busy(target, async () => {
    await api('/documents/' + target.dataset.id, { method: 'DELETE' });
    dialog.close();
    await render(false);
    announce('Document removed.');
  });
  else if (action === 'refresh-plan') void busy(target, () => refreshApplication(currentPlan()));
  else if (action === 'sign-out') void busy(target, async () => {
    await api('/auth/sign-out', { method: 'POST' });
    session = await api('/session');
    setHash('');
  });
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && (event.target as Element).id === 'search') {
    const toggle = document.querySelector<HTMLElement>('[data-action="pathway-search"]');
    toggle.click();
    toggle.focus();
  }
});

document.addEventListener('input', event => {
  const target = event.target as HTMLInputElement;
  rememberResearch(target.closest<HTMLFormElement>('#editor-form'),checklist);
  if (target.id === 'directory-title') filterAdminDirectory();
  if (target.id === 'search') {
    filters.search = target.value;
    updateResults();
  }
});

let modelPreferenceSave = Promise.resolve();
document.addEventListener('change', event => {
  const target = event.target as HTMLInputElement;
  if (target.matches('#check-item-form [name="document"]')) target.form.querySelector<HTMLElement>('[data-step-tag]').hidden = !target.checked;
  if (target.name === 'research-country') rememberResearchCountry(target.value);
  if (target.name === 'research-model') {
    const model = target.value;
    modelPreferenceSave = modelPreferenceSave.then(() => api('/admin/research/preference',{method:'PUT',data:{model}}))
      .catch(error => announce('Model preference was not saved. '+error.message,'error'));
  }
  rememberResearch(target.closest<HTMLFormElement>('#editor-form'),checklist);
  if (target.name === 'directory-country' || target.id==='directory-group') filterAdminDirectory();
  if (target.id === 'price-scope') {
    const global = target.value === 'global';
    dialog.querySelector<HTMLElement>('#price-markets').hidden = global;
    dialog.querySelector<HTMLElement>('#billing-currency').innerHTML = billingCurrency(!global);
  }
  if (target.name === 'passport-filter') {
    filters.passport = target.value;
    updateResults();
  }
  if (target.name === 'destination') {
    filters.countries = [...target.closest('destination-picker').querySelectorAll<HTMLInputElement>('[name="destination"]:checked')].map(input => input.value);
    updateResults();
  }
  if (target.id === 'purpose' || target.id==='mobile-purpose') {
    filters.purpose = target.value;
    updateResults();
  }
  if (target.dataset.check) {
    const complete = target.checked;
    void busy(target, async () => {
      try {
        await api('/plans/' + currentPlan() + '/checks/' + target.dataset.check, { method: 'PUT', data: { complete } });
        const count = page.querySelectorAll<HTMLElement>('[data-check]:checked').length;
        const progress = page.querySelector('progress');
        progress.value = count;
        progress.nextElementSibling.textContent = count + ' of ' + progress.max + ' steps complete';
      } catch (error) {
        target.checked = !complete;
        throw error;
      }
    });
  }
});

async function encodeImage(file, maxDimension=960) {
  if (file.size > 12*1024*1024) throw new Error('Choose an image under 12 MB.');
  const image = new Image();
  const url = URL.createObjectURL(file);
  try {
    image.src = url;
    try { await image.decode(); } catch { throw new Error('Choose a readable JPEG, PNG or WebP image.'); }
    const scale = Math.min(1,maxDimension/image.naturalWidth,maxDimension/image.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1,Math.round(image.naturalWidth*scale));
    canvas.height = Math.max(1,Math.round(image.naturalHeight*scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fbf5eb';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    return canvas.toDataURL('image/jpeg',0.78).split(',')[1];
  } finally { URL.revokeObjectURL(url); }
}

async function editorForm(form: HTMLFormElement, fields: FormData) {
  const id = form.dataset.id;
  const data: Record<string,any> = Object.fromEntries(fields);
  const picture = fields.get('card_image');
  delete data.card_image;
  if (picture instanceof File && picture.size) data.card_image = await encodeImage(picture);
  if (!data.category) { revealTab(form.querySelector('#category')); throw new Error('Choose a purpose.'); }
  if (!data.country_code) { revealTab(form.querySelector('#country_code')); throw new Error('Choose a country.'); }
  data.passport_countries = fields.getAll('passport_countries');
  data.facts = {};
  for (const [, metrics] of factGroups) for (const [key] of metrics) {
    data.facts[key] = fields.get(key);
    delete data[key];
  }
  data.published = fields.has('published');
  data.revision = Number(form.dataset.revision);
  if (!checklist.length && data.published) { revealTab(form.querySelector('#requirements')); throw new Error('Add a checklist item before publishing.'); }
  data.requirements = checklist;
  const candidate=form.closest<HTMLElement>('.research-route');
  if (candidate) data.research=candidateEvidence(candidate.dataset.route);
  await api('/admin/pathways' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', data });
  pathways = undefined;
  if (candidate) dropResearch(candidate.dataset.route);
  else setHash('admin/pathways');
  announce('Pathway saved.');
}

document.addEventListener('submit', event => {
  const form = event.target as HTMLFormElement;
  event.preventDefault();
  const fields = new FormData(form);
  const formId = form.getAttribute('id');
  if (formId==='registered-user-search' || formId==='action-log-filters') {
    const params = new URLSearchParams();
    for (const [key,value] of fields) if (String(value).trim()) params.set(key,String(value).trim());
    const route=formId==='action-log-filters' ? 'admin/actions' : 'admin/users';
    setHash(route+(params.size ? '?'+params : ''));
    return;
  }
  if (formId==='research-run') {
    void runResearch(api,fields.get('research-country'),fields.get('research-model')).catch(error=>announce(error.message,'error'));
    return;
  }
  const control = event.submitter || form.querySelector<HTMLElement>('button[type="submit"]');
  if (!control) return;
  void busy(control, async () => {
    if (formId==='application-passport-form') {
      const passport = String(fields.get('application-passport') || '');
      if (!passport) throw new Error('Choose your passport country.');
      return form.dataset.refresh==='true' ? refreshApplication(form.dataset.id,passport) : savePathway(form.dataset.id,passport);
    }
    if (formId==='edit-profile') {
      const photo=fields.get('profile-photo');
      const data={name:fields.get('profile-name'),photo:photo instanceof File && photo.size ? await encodeImage(photo,384) : undefined};
      await api('/profile',{method:'PATCH',data});
      if (form.isConnected && dialog.open) { dialog.close(); await activeRegions.fill(page,'portfolio'); }
      announce('Profile updated.');
      return;
    }
    if (formId === 'add-passport') {
      const country = form.dataset.country || String(fields.get('passport-country') || '');
      if (!country) throw new Error('Choose the country that issued your passport.');
      const file=fields.get('passport-file');
      if (!(file instanceof File) || !file.size || file.size>10_000_000) throw new Error('Choose a passport copy up to 10 MB.');
      await api('/profile/passports/'+encodeURIComponent(country),{method:'PUT',file});
      if (dialog.contains(form) && dialog.open) dialog.close();
      if (form.isConnected) await activeRegions.fill(page,'portfolio');
      announce('Passport added.');
      return;
    }
    if (await saveVisaForm(form,fields,api,currentPlan())) {
      await render(false);
      const order=form.dataset.createdOrder;
      if(order) document.querySelector<HTMLElement>('[data-order-summary="'+CSS.escape(order)+'"]')?.focus();
      announce(order?'Your quote is ready. Check the total before paying.':'Updated.');
      return;
    }
    if (await saveSupportForm(form,fields,api,currentPlan())) { await render(false); announce('Saved.'); return; }
    if (formId === 'accept-policies') {
      const owner = session;
      const accepted = {[form.dataset.policy]:form.dataset.version};
      const policies = await api('/policies/accept',{method:'POST',data:{accepted}});
      if (owner === session) {
        session.policies = policies;
        renderPolicyNotice();
      }
    } else if (formId === 'saved-file' || formId === 'step-note' || formId === 'edit-tag') {
      if (formId === 'saved-file') await api('/plans/'+currentPlan()+'/documents/'+form.dataset.item,{method:'POST',data:{documentId:fields.get('saved')}});
      if (formId === 'step-note') await api('/plans/'+currentPlan()+'/notes'+(form.dataset.item ? '/'+form.dataset.item : ''),{method:'PUT',data:{note:fields.get('note')}});
      if (formId === 'edit-tag') await api('/documents/'+form.dataset.id,{method:'PATCH',data:{tag:fields.get('tag') as string}});
      dialog.close();
      if (formId==='edit-tag') await activeRegions.fill(page,'documents');
      else await render(false);
      announce('Saved.');

    } else if (formId === 'check-item-form') {
      const id = form.dataset.id || crypto.randomUUID();
      const item = {id,passport_countries:fields.getAll('step-passports'),label:(fields.get('label') as string).trim(),detail:(fields.get('detail') as string).trim(),documentTag:fields.has('document') ? fields.get('tag') : null,document:fields.has('document')};
      if (!item.label || !item.detail) throw new Error('Enter a title and instructions.');
      if (form.dataset.id) checklist = checklist.map(step => step.id === id ? item : step);
      else checklist.push(item);
      page.querySelector<HTMLElement>('#requirements').innerHTML = checklistRows();
    rememberResearch(page.querySelector<HTMLFormElement>('#editor-form'),checklist);
      dialog.close();
    } else if (formId === 'email-start') {
      const email=fields.get('email');
      await api('/auth/email/start',{method:'POST',data:{email}});
      showDialog('Check your email',`<p>Enter the six-digit code sent to <span translate="no">${escape(email)}</span>. It expires in 10 minutes.</p>${field('Sign-in code','code',input('code','','required inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6"'))}`,{formId:'email-verify',actions:submit('Verify and continue')});
    } else if (formId==='email-verify') {
      await api('/auth/email/verify',{method:'POST',data:{code:fields.get('code')}});
      dialog.close(); session=await api('/session'); setHash('resume');
    } else if (formId==='legacy-login') {
      const optionsJSON=await api('/auth/legacy/options',{method:'POST',data:{handle:fields.get('handle')}});
      await api('/auth/legacy/verify',{method:'POST',data:await startAuthentication({optionsJSON})});
      session=await api('/session'); setHash('account');
    } else if (formId==='price-form') {
      const markets = fields.get('price-scope') === 'global' ? ['*'] : fields.getAll('markets');
      if (!markets.length) throw new Error('Select at least one country.');
      await api('/admin/billing/prices',{method:'POST',data:{countries:markets,currency:fields.get('currency'),amount:fields.get('amount')}});
      dialog.close();
      await render(false); announce('Monthly price published.');
    } else if (formId==='preview-price') {
      const {price}=await api('/admin/billing/preview?country='+encodeURIComponent(String(fields.get('preview-country'))));
      form.querySelector('output').textContent=price ? price.currency+' '+price.amount+' per month' : 'Publish a default USD price.';
    }
    else if (formId === 'editor-form') await editorForm(form, fields);
    else if (formId === 'validation-request-form') {
      const result = await api('/pathways/' + form.dataset.pathway + '/validation-requests', { method: 'POST', data: { reason: fields.get('reason') } });
      dialog.close();
      await refreshReviews();
      announce(result.created ? 'Revalidation request sent.' : 'You already have a request for this pathway.');
    } else if (formId === 'request-status-form') {
      await api('/admin/validation/' + form.dataset.request, { method: 'PUT', data: { state: fields.get('state'), note: fields.get('staff-note'), reply: fields.get('reply') } });
      dialog.close();
      await activeRegions.fill(page,'validation');
      announce('Request updated.');
    } else if (form.dataset.pageAccess) {
      await api('/admin/'+form.dataset.kind+'/'+form.dataset.pageAccess,{method:'PUT',data:{pages:fields.getAll('pages')}});
      await activeRegions.fill(page,form.dataset.kind==='team' ? 'staff' : 'invites');
      dialog.close(); announce('Page access updated.');
    } else if (formId === 'add-admin') {
      const data = {email:fields.get('admin-email'),pages:fields.getAll('pages')};
      if (form.dataset.inviteStaff==='true') {
        const invitation = await api('/admin/invites',{method:'POST',data});
        await activeRegions.fill(page,'invites');
        if (invitation.sent) { dialog.close(); announce('Invitation sent.'); }
        else showDialog('Share this invitation',`<p>Send this link to ${escape(data.email)}. It expires in 48 hours.</p>${field('Invitation link','invite-link',input('invite-link',invitation.link,'readonly'))}`);
        return;
      }
      const result = await api('/admin/team',{method:'POST',data});
      dialog.close(); await activeRegions.fill(page,'staff'); announce(result.added ? 'Admin access granted.' : 'This administrator already has access.');
    } else if (formId === 'upload-form') {
      const file = fields.get('document');
      if (!(file instanceof File) || !file.size || file.size >= 1_000_000) throw new Error('Choose a non-empty file under 1 MB.');
      await api('/plans/' + currentPlan() + '/documents/' + form.dataset.item, { method: 'POST', file, tag:fields.get('tag') as string });
      dialog.close();
      await render(false);
      announce('Document uploaded.');
    }
  });
});

function checkReviewUpdates() {
  if (session.user && !document.hidden) {
    if (/^#\/(updates|notifications|pathway)(?:\/|$)/.test(location.hash)) void refreshReviews().catch(()=>{});
    void refreshNotifications().catch(()=>{});
  }
}
window.addEventListener('focus',checkReviewUpdates);
setInterval(checkReviewUpdates,60000);
window.addEventListener('hashchange', () => {
  if (location.hash !== '#main') void render();
});
const initialRoute = location.hash.replace(/^#\/?/,'').split(/[/?]/)[0];
if (['about','terms','privacy','cookies'].includes(initialRoute)) content.paint(infoPage(initialRoute));
const startup = setTimeout(()=>content.waiting('Loading account'),140);
let initialSessionLoaded=false;
try { session = await api('/session'); initialSessionLoaded=true; } catch { /* Sign-in can be retried. */ }
clearTimeout(startup);
if (location.search.includes('auth=google-failed') && session.user) history.replaceState(null, '', '/' + location.hash);
mountLanguages(api,session.translationEnabled,announce);
await render(true,initialSessionLoaded);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
