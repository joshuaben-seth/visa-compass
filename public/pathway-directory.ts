import {countryLabel,countryPicker} from './countries.ts';
import {control,escape,field,icon,input,option,select} from './ui.ts';
import {factGroups} from '../src/pathway-facts.ts';
import type {DirectoryAdminRow} from '../src/types.ts';

const groupOptions=[
  ['country','Country'],['category','Pathway purpose'],['status','Publication status'],['none','No grouping'],
  ...factGroups.flatMap(([,fields])=>fields.filter(([, ,type])=>Array.isArray(type)).map(([key,label])=>[key,label]))
];
const status=(p:DirectoryAdminRow)=>p.archived?'Archived':p.published?'Published':'Draft';

export function pathwayDirectory(items:DirectoryAdminRow[],adminId:string) {
  const storageKey='vc-pathway-group:'+adminId;
  let grouping='country';
  try {
    const saved=localStorage.getItem(storageKey);
    if (groupOptions.some(([key])=>key===saved)) grouping=saved;
  } catch { /* The current view also works without storage. */ }
  const countries=[...new Map(items.map(p=>[p.country_code,p.country]))].sort((a,b)=>a[1].localeCompare(b[1]));
  const sorted=[...items].sort((a,b)=>a.title.localeCompare(b.title));
  function groupName(p:DirectoryAdminRow) {
    if (grouping==='country') return p.country;
    if (grouping==='category') return p.category;
    if (grouping==='status') return status(p);
    return p.facts?.[grouping] || 'Unspecified';
  }
  function row(p:DirectoryAdminRow) {
    const caption=[grouping!=='country' && countryLabel(p.country_code,p.country),grouping!=='category' && p.category,grouping!=='status' && status(p)].filter(Boolean).join(' · ');
    return `<li class="row between"><div><strong>${escape(p.title)}</strong><p class="muted">${escape(caption)}</p></div>
      ${p.archived ? control('Restore as draft',`data-restore="${escape(p.id)}"`,'button-outline') : `<a class="button button-outline" href="#/admin/edit/${encodeURIComponent(p.id)}">Edit</a>`}</li>`;
  }
  function results(matches:DirectoryAdminRow[],expand=false) {
    if (!matches.length) return '<p>No matching pathways.</p>';
    if (grouping==='none') return '<ul class="files">'+matches.map(row).join('')+'</ul>';
    const groups=new Map<string,DirectoryAdminRow[]>();
    for (const p of matches) {
      const name=groupName(p);
      if (!groups.has(name)) groups.set(name,[]);
      groups.get(name).push(p);
    }
    return [...groups].sort(([a],[b])=>a.localeCompare(b)).map(([name,children])=>{
      const label=grouping==='country' ? countryLabel(children[0].country_code,name) : name;
      return `<details ${expand?'open':''}><summary><span>${escape(label)}</span><small>${children.length} ${children.length===1?'pathway':'pathways'}</small>${icon('down')}</summary><ul class="files">${children.map(row).join('')}</ul></details>`;
    }).join('');
  }
  const html=`<div class="fields directory-tools">${field('Countries','directory-country',countryPicker('directory-country',countries,[],'All countries',true))}
    ${field('Pathway','directory-title',input('directory-title','','type="search" placeholder="Search by title"'))}
    ${field('Group by','directory-group',select('directory-group',groupOptions.map(([key,label])=>option(key,grouping,label))))}</div>
    <div id="admin-results">${results(sorted)}</div>`;
  function update(root:HTMLElement) {
    const selected=new Set([...root.querySelectorAll<HTMLInputElement>('[name="directory-country"]:checked')].map(input=>input.value));
    const query=root.querySelector<HTMLInputElement>('#directory-title').value.trim().toLowerCase();
    const chosen=root.querySelector<HTMLSelectElement>('[name="directory-group"]').value;
    if (chosen!==grouping) {
      grouping=chosen;
      try { localStorage.setItem(storageKey,grouping); } catch { /* Keep the choice for this visit. */ }
    }
    root.querySelector('#admin-results').innerHTML=results(sorted.filter(p=>(!selected.size || selected.has(p.country_code)) && p.title.toLowerCase().includes(query)),Boolean(selected.size || query));
  }
  return {html,update};
}
