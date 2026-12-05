import {control,escape} from './ui.ts';
import {skeleton} from './skeleton.ts';

// Regions belong to one render. Late responses may only update that render's live nodes.
export class LoadingRegions {
  private tasks = new Map<string,{label:string;load:()=>Promise<string>}>();
  constructor(private current:()=>boolean) {}

  region(key:string,label:string,load:()=>Promise<string>) {
    this.tasks.set(key,{label,load});
    return `<div data-load="${key}"></div>`;
  }

  async fill(root:HTMLElement,only?:string) {
    await Promise.all([...this.tasks].map(async ([key,task])=>{
      if (only && key!==only) return;
      const node = root.querySelector<HTMLElement>(`[data-load="${key}"]`);
      if (!node) return;
      const request = Symbol();
      pending.set(node,request);
      const live = ()=>this.current() && node.isConnected && pending.get(node)===request;
      node.setAttribute('aria-busy','true');
      const timer = setTimeout(()=>{
        if (live() && !node.hasChildNodes()) node.innerHTML=skeleton('rows',task.label);
      },140);
      try {
        const html = await task.load();
        if (live() && previous.get(node)!==html) {
          node.innerHTML=html;
          previous.set(node,html);
        }
      } catch (error) {
        if (live()) {
          previous.delete(node);
          node.innerHTML=`<p role="alert">${escape(error.message)}</p>${control('Try again',`data-retry-region="${key}"`,'button-outline')}`;
        }
      } finally {
        clearTimeout(timer);
        if (live()) node.removeAttribute('aria-busy');
      }
    }));
  }
}
const previous = new WeakMap<HTMLElement,string>();
const pending = new WeakMap<HTMLElement,symbol>();

// Keep backoffice navigation mounted while its content changes.
export class PageContent {
  private key = '';
  private html: string;
  private nav = '';
  constructor(private root:HTMLElement) {}

  begin(key:string,nav:string) {
    if (key!==this.key) {
      this.clear();
      this.key=key;
    }
    this.navigation(nav);
  }

  navigation(nav:string) {
    if (this.nav===nav) return;
    const previous = this.root.querySelector(':scope > .admin-tabs');
    if (previous && nav) {
      const template = document.createElement('template');
      template.innerHTML=nav;
      const links = [...previous.querySelectorAll('a')];
      const next = [...template.content.querySelectorAll('a')];
      if (links.length===next.length && links.every((link,i)=>link.href===next[i].href)) {
        links.forEach((link,i)=>{
          if (next[i].hasAttribute('aria-current')) link.setAttribute('aria-current','page');
          else link.removeAttribute('aria-current');
        });
      } else previous.replaceWith(template.content);
    } else {
      previous?.remove();
      if (nav) this.root.insertAdjacentHTML('afterbegin',nav);
    }
    this.nav=nav;
  }

  clear() {
    const nav = this.root.querySelector(':scope > .admin-tabs');
    for (const child of [...this.root.childNodes]) if (child!==nav) child.remove();
    this.html=undefined;
  }

  paint(html:string) {
    if (html===this.html) return false;
    this.clear();
    this.root.insertAdjacentHTML('beforeend',html);
    this.html=html;
    return true;
  }

  waiting(label:string,heading='') {
    if (this.html===undefined) this.paint(heading+skeleton('rows',label));
  }
}
