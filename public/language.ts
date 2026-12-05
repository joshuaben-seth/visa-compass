import {field,searchablePicker,submit} from './ui.ts';
import {showDialog,dialog} from './modal.ts';

const standard=['en','es','ca','eo','gl','hr'];
const extended=['ar','bn','bg','cs','da','de','el','fa','fi','fr','gu','ha','he','hi','hu','id','ig','it','ja','ko','mr','ms','nl','no','pa','pl','pt','ro','ru','sq','sv','sw','ta','te','th','tr','uk','ur','vi','yo','zh-CN','zh-TW'];
const skipped='script,style,svg,textarea,input,option,[translate="no"],.brand,#admin-link,#account a[href="#/account"],[download],.filename,.note-text,#saved-file guide-select,#toast,#page[data-area="admin"],#language-button,#language-form';
const key='vc-reading-language';

export function mountLanguages(api,cloud,announce) {
  const languages=cloud ? [...standard,...extended] : standard;
  const choices=languages.map(code=>[code,new Intl.DisplayNames([code],{type:'language'}).of(code)]);
  const trigger=document.querySelector<HTMLElement>('#language-button');
  let language='en';
  try { const saved=localStorage.getItem(key); if(languages.includes(saved)) language=saved; } catch {}
  let timer,working=false,dirty=false,failed=false,hadTranslations=false;
  const originals=new WeakMap(), cache=new Map();
  const admin=()=>/^#\/admin(?:\/|$)/.test(location.hash);
  function schedule() {
    dirty=true;
    clearTimeout(timer);
    timer=setTimeout(refresh,50);
  }
  async function refresh() {
    if (working) return;
    working=true;dirty=false;
    const target=admin() ? 'en' : language;
    trigger.hidden=admin();
    if (document.documentElement.lang!==target) document.documentElement.lang=target;
    document.documentElement.dir=['ar','he','fa','ur'].includes(target)?'rtl':'ltr';
    try {
      if (target==='en' && !hadTranslations) return;
      const nodes=[];
      function collect(node: Node, element: Element) {
        const value=node.nodeValue;
        if (!value?.trim() || element.closest(skipped) || element.closest('dialog')?.querySelector<HTMLElement>('#language-form')) return;
        let rec=originals.get(node);
        if (!rec || rec.shown!==value) originals.set(node,rec={source:value,shown:value});
        if (/\p{L}/u.test(rec.source)) nodes.push([node,rec]);
      }
      const walk=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
      while(walk.nextNode()) collect(walk.currentNode,walk.currentNode.parentElement);
      for (const element of document.querySelectorAll<HTMLElement>('[placeholder],[aria-label]')) {
        for (const name of ['placeholder','aria-label']) {
          const attribute=element.getAttributeNode(name);
          if (attribute && !element.closest<HTMLElement>('[translate="no"],#page[data-area="admin"],#saved-file guide-select,.brand') && !element.closest('dialog')?.querySelector<HTMLElement>('#language-form')) {
            // Translate control descriptions without reading any entered values.
            collect(attribute,element.matches('input,textarea') ? element.parentElement : element);
          }
        }
      }
      const memo=cache.get(target) || new Map();
      cache.set(target,memo);
      const phrases=[...new Set(nodes.map(([,rec])=>rec.source.trim()))].filter(s=>!memo.has(s));
      if (target!=='en' && !failed) {
        while (phrases.length) {
          const batch=[];let length=0;
          while(phrases.length && batch.length<64 && length+phrases[0].length<=6000) {
            batch.push(phrases.shift());length+=batch.at(-1).length;
          }
          if (!batch.length) {phrases.shift();continue;}
          const {translations}=await api('/translate',{method:'POST',data:{phrases:batch,target}});
          batch.forEach((s,i)=>memo.set(s,translations[i]));
          if (language!==target || admin()) return;
        }
      }
      hadTranslations=target!=='en';
      for (const [node,rec] of nodes) {
        const result=target==='en'?rec.source:memo.get(rec.source.trim());
        if (result==null || node.nodeValue!==rec.shown || !(node.ownerElement || node).isConnected) continue;
        const next=target==='en'?result:rec.source.replace(rec.source.trim(),()=>result);
        if(node.nodeValue!==next) node.nodeValue=rec.shown=next;
      }
    } catch(error) {
      failed=true; document.documentElement.lang='en';
      announce(error.message+' Open Language to retry.','warning');
    } finally {working=false;if(dirty) schedule();}
  }
  new MutationObserver(schedule).observe(document.body,{childList:true,subtree:true,characterData:true,attributeFilter:['placeholder','aria-label']});
  window.addEventListener('hashchange',schedule);
  trigger.onclick=()=>showDialog('Website language',
    field('Read VisaCompass in','reading-language',searchablePicker('reading-language',choices,[language],{noun:'languages',placeholder:'Choose a language'}))+
    '<p class="muted">Visible page text is sent to the translation service. Your notes and files stay in their original language. For other languages in Safari, open the Page menu and choose Translate Website.</p>',
    {formId:'language-form',actions:submit('Apply language')});
  document.addEventListener('submit',event=>{
    if(!(event.target instanceof HTMLFormElement) || event.target.id!=='language-form') return;
    event.preventDefault();
    const value=new FormData(event.target).get('reading-language');
    if(typeof value!=='string' || !languages.includes(value)) return;
    language=value;failed=false;
    try {localStorage.setItem(key,value);} catch {}
    dialog.close();schedule();
  });
  schedule();
}
