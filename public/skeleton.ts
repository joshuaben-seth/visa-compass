import {escape} from './ui.ts';

export function skeleton(layout:'rows'|'form'|'document',label:string) {
  const body = layout==='document' ? '<span class="sk-block sk-document"></span>' :
    '<span class="sk-block sk-line"></span><span class="sk-block sk-short"></span>';
  return `<div class="sk-status" role="status"><span class="sk-label">${escape(label)}</span><div class="stack" aria-hidden="true">${body}</div></div>`;
}
