import {staffPages} from '../src/staff-pages.ts';
import type {LoadingRegions} from './loading.ts';
import {dataTable,escape,field,option,searchablePicker,select,submit} from './ui.ts';

const labels = new Map<string,string>(staffPages);
const dateTime = new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'medium'});

export function actionLogPage(regions:LoadingRegions,api,params:URLSearchParams) {
  const module=params.get('module') || '', actor=params.get('actor') || '';
  const administrators=regions.region('administrators','Loading administrator filter',async()=>{
    const users=await api('/admin/actions/administrators');
    return field('Administrator','actor',searchablePicker('actor',[['','All administrators'],...users.map(u=>[u.actor_id,u.actor_email])],[actor],{placeholder:'All administrators',noun:'administrators'}));
  });
  const results=regions.region('actions','Loading admin actions',async()=>{
    const {items,older,newer}=await api('/admin/actions?'+params);
    const rows=items.map(entry=>[
      escape(dateTime.format(new Date(entry.created_at))),escape(entry.actor_email),escape(labels.get(entry.module) || entry.module),
      escape(entry.action)+(entry.target ? '<small>'+escape(entry.target)+'</small>' : ''),
      entry.status==null ? 'Unconfirmed' : entry.status<400 ? 'Completed' : entry.status===403 ? 'Denied' : 'Failed ('+escape(entry.status)+')'
    ]);
    function link(key:string,id:number,label:string) {
      if (!id) return '';
      const next=new URLSearchParams(params);
      next.delete('older'); next.delete('newer'); next.set(key,String(id));
      return `<a class="button button-outline" href="#/admin/actions?${escape(next.toString())}">${label}</a>`;
    }
    return (rows.length ? dataTable(['Time','Administrator','Module','Action and target','Outcome'],rows,'Administrator actions') :
      '<p>No actions match these filters.</p>')+
      (older || newer ? `<nav class="row" aria-label="Action log pages">${link('newer',newer,'Newer')}${link('older',older,'Older')}</nav>` : '');
  });
  return `<section class="panel flow"><h1>Admin action log</h1><form class="action-log-filters" id="action-log-filters">
    ${field('Module','module',select('module',[option('',module,'All modules'),...staffPages.map(([key,label])=>option(key,module,label))]))}
    ${administrators}<div class="row">${submit('Apply filters')}${params.size ? '<a href="#/admin/actions">Clear</a>' : ''}</div></form>
    ${results}</section>`;
}
