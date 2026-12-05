import {countryOptions,countryLabel,countryPicker} from './countries.ts';
import {dataTable,escape,field,input,select,option,submit} from './ui.ts';
import {staffPages} from '../src/staff-pages.ts';

const sections = [
  ['','Overview'],['applications','Applications'],['documents','Documents'],['activity','Pathway history'],
  ['billing','Billing'],['support','Support'],['notices','Policy acceptances']
];
const dates = new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'});
function date(value) {
  if (!value) return '';
  const instant = new Date(typeof value==='string' && /^\d{4}-\d\d-\d\d /.test(value) ? value.replace(' ','T')+'Z' : value);
  return Number.isFinite(+instant) ? dates.format(instant) : '';
}
function url(id:string,params:URLSearchParams) {
  return '#/admin/users'+(id ? '/'+encodeURIComponent(id) : '')+(params.size ? '?'+params : '');
}
function pager(id,params,key,page,more) {
  if (page===1 && !more) return '';
  function link(number,label) {
    const next = new URLSearchParams(params);
    next.set(key,String(number));
    return `<a class="button button-outline" href="${escape(url(id,next))}">${label}</a>`;
  }
  return `<nav class="row" aria-label="Results pages">${page>1 ? link(page-1,'Previous') : ''}<span>Page ${page}</span>${more ? link(page+1,'Next') : ''}</nav>`;
}
function choice(params,key,label,choices) {
  return field(label,key,select(key,[option('',params.get(key)||'','All'),...choices.map(v=>option(v,params.get(key),v))]));
}

export async function registeredUserPage(regions: import('./loading.ts').LoadingRegions,api,id:string,params:URLSearchParams) {
  const filters = new URLSearchParams();
  for (const key of ['q','role','subscription','applications','passport','page']) {
    if (params.get(key)) filters.set(key,params.get(key));
  }
  if (!id) {
    const toolbar = `<form class="member-filters" id="registered-user-search">
      ${field('Name, email or account ID','q',input('q',filters.get('q')||'','type="search" maxlength="254"'))}
      ${choice(filters,'role','Role',['Member','Staff','Owner'])}${choice(filters,'subscription','Subscription',['Free','Paid'])}
      ${choice(filters,'applications','Applications',['Started','None'])}
      ${field('Passport country','passport',countryPicker('passport',[['','All countries'],...countryOptions],[filters.get('passport')||''],'All countries'))}<div class="row">${submit('Search')}${filters.size ? '<a href="#/admin/users">Clear</a>' : ''}</div></form>`;
    const results=regions.region('users','Loading registered users',async()=>{
      const {users,page,more}=await api('/admin/users?'+filters);
      const records = users.map(u=>[
        `<a class="source" href="${escape(url(u.id,filters))}">${escape(u.name || u.email || u.id)}</a>${u.email && u.email!==u.name ? '<small>'+escape(u.email)+'</small>' : ''}`,
        escape(u.role),u.paid?'Paid':'Free',escape(u.applications),escape(date(u.created_at))
      ]);
      return `${records.length ? dataTable(['User','Role','Subscription','Applications','Registered'],records,'Registered users') : '<p>No users match this search.</p>'}
        ${pager('',filters,'page',page,more)}`;
    });
    return `<section class="panel flow"><h1>Registered users</h1>${toolbar}${results}</section>`;
  }
  const section = params.get('section') || '';
  const result = await api('/admin/users/'+encodeURIComponent(id)+(section ? '/'+encodeURIComponent(section) : '')+'?page='+encodeURIComponent(params.get('historyPage') || '1'));
  const u = result.identity;
  const name = u.name || u.email || u.id;
  const sectionLinks = sections.map(([key,label])=>{
    const next = new URLSearchParams(filters);
    if (key) next.set('section',key);
    return `<a href="${escape(url(id,next))}" ${key===section?'aria-current="page"':''}>${label}</a>`;
  }).join('');
  const account = [
    ['Account ID',u.id],['Email',u.email || 'No linked email'],['Registered',date(u.created_at)],['Role',u.role],
    ['Linked sign-in methods',[u.email && 'Email code',u.google && 'Google',u.handle && 'Passkey'].filter(Boolean).join(', ')],
    ...(u.handle ? [['Passkey username',u.handle]] : []),
    ...(u.role!=='Member' ? [['Backoffice pages',staffPages.filter(([key])=>u.pages.includes(key)).map(([,label])=>label).join(', ') || 'None']] : []),
    ['Passport countries',u.passports.map(code=>countryLabel(code)).join(', ') || 'None recorded'],['Subscription',u.paid?'Paid':'Free'],
    ['Applications',u.applications],['Selected free application',u.free_plan || 'None selected'],['Saved documents',u.files],
    ['Last pathway viewed',date(u.last_viewed) || 'No recorded views']
  ];
  function value(label,v) {
    if (v===null || v==='') return 'Not recorded';
    if (['Started','Viewed','Uploaded','Created','Accepted','Paid_until'].includes(label)) return date(v);
    if (label==='Passport' || label==='Destination') return countryLabel(v);
    return String(v);
  }
  const title = sections.find(([key])=>key===section)?.[1];
  let content;
  if (!section) content = '<dl class="member-summary">'+account.map(([k,v])=>`<div><dt>${escape(k)}</dt><dd>${escape(v)}</dd></div>`).join('')+'</dl>';
  else if (!result.records.length) content = '<p>No records on this page.</p>';
  else {
    const keys = Object.keys(result.records[0]);
    content = dataTable(keys.map(k=>k.replaceAll('_',' ')),result.records.map(record=>keys.map(key=>escape(value(key,record[key])))),title);
  }
  return `<section class="panel flow"><a class="back" href="${escape(url('',filters))}">Back to registered users</a>
    <header class="row">${u.photo ? '<img class="member-portrait" src="/api/admin/users/'+encodeURIComponent(id)+'/photo" alt="">' : ''}
      <div><h1>${escape(name)}</h1><p class="muted">${escape(u.email || 'No linked email')}</p></div></header>
    <nav class="admin-tabs" aria-label="User profile sections">${sectionLinks}</nav>${content}
    ${section ? pager(id,params,'historyPage',result.page,result.more) : ''}</section>`;
}
