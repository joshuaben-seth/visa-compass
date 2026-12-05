import { escape, iconButton } from './ui.ts';

export const dialog = document.querySelector<HTMLDialogElement>('#dialog');
let opener;
let drag;
let dragged = false;
const widths = {small: '24rem', medium: '32rem', large: '48rem'};

export function showDialog(title, body, {size = 'medium', width, actions = '', formId, formAttrs = '', resizable = false, safeFocus = false}: {size?:string;width?:string;actions?:string;formId?:string;formAttrs?:string;resizable?:boolean;safeFocus?:boolean} = {}) {
  const toast = dialog.querySelector<HTMLElement>('#toast');
  if (toast) document.body.append(toast);
  if (!dialog.open) opener = document.activeElement;
  dialog.style.removeProperty('--user-width');
  dialog.style.removeProperty('--user-height');
  dialog.style.setProperty('--modal-width', width || widths[size]);
  const grip = resizable ? iconButton('resize', 'Resize dialog. Drag or use arrow keys.', 'data-resize') : '';
  const contents = `<div class="modal-body flow">${body}</div>
    ${actions || grip ? `<footer class="modal-footer">${actions}${grip}</footer>` : ''}`;
  dialog.innerHTML = `<header class="modal-header"><h2 id="dialog-title" tabindex="-1">${escape(title)}</h2>
    ${iconButton('close','Close dialog','data-close')}</header>
    ${formId ? `<form class="modal-content" id="${formId}" ${formAttrs}>${contents}</form>` : `<div class="modal-content">${contents}</div>`}`;
  if (!dialog.open) dialog.showModal();
  dialog.querySelector<HTMLElement>(safeFocus ? '[data-close]' : '#dialog-title').focus({preventScroll: true});
}

dialog.addEventListener('close', () => {
  if (dialog.open) return;
  if (opener?.isConnected) opener.focus({preventScroll: true});
  else if (dialog.contains(document.activeElement) || document.activeElement === document.body) document.querySelector('main').focus({preventScroll:true});
  opener = undefined;
});
function resize(width, height) {
  dialog.style.setProperty('--user-width', Math.min(innerWidth - 32, Math.max(300,width))+'px');
  dialog.style.setProperty('--user-height', Math.min(innerHeight - 32, Math.max(224,height))+'px');
}
dialog.addEventListener('pointerdown', e => {
  const grip = (e.target as Element).closest<HTMLElement>('[data-resize]');
  if (!grip || e.button !== 0) return;
  drag = {x:e.clientX,y:e.clientY,width:dialog.offsetWidth,height:dialog.offsetHeight};
  dragged = false;
  grip.setPointerCapture(e.pointerId);
});
dialog.addEventListener('pointermove', e => {
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (Math.abs(dx) + Math.abs(dy) < 3 && !dragged) return;
  dragged = true;
  resize(drag.width + 2*dx, drag.height + 2*dy);
});
dialog.addEventListener('lostpointercapture', () => { drag = undefined; });
dialog.addEventListener('click', e => {
  if ((e.target as Element).closest<HTMLElement>('[data-close]')) dialog.close();
  if ((e.target as Element).closest<HTMLElement>('[data-resize]') && !dragged) {
    if (dialog.style.getPropertyValue('--user-width')) {
      dialog.style.removeProperty('--user-width');
      dialog.style.removeProperty('--user-height');
    } else resize(768, Math.max(dialog.offsetHeight, 420));
  }
  dragged = false;
});
dialog.addEventListener('keydown', e => {
  if ((e.target as Element).matches('[data-resize]')) {
    const delta = {ArrowLeft:[-24,0],ArrowRight:[24,0],ArrowUp:[0,-24],ArrowDown:[0,24]}[e.key];
    if (delta) {
      e.preventDefault();
      resize(dialog.offsetWidth+delta[0], dialog.offsetHeight+delta[1]);
    }
  }
  if (e.key !== 'Tab') return;
  const stops = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href]')]
    .filter(el => el.tabIndex >= 0 && el.getClientRects().length);
  if (e.shiftKey && (e.target === stops[0] || (e.target as Element).id === 'dialog-title')) {
    e.preventDefault(); stops.at(-1)?.focus();
  } else if (!e.shiftKey && e.target === stops.at(-1)) {
    e.preventDefault(); stops[0]?.focus();
  }
});

customElements.define('vc-side-panel', class extends HTMLElement {
  constructor() {
    super();
    this.addEventListener('click', event => {
      if ((event.target as Element).closest('vc-side-panel') !== this) return;
      const sheet = this.querySelector<HTMLDialogElement>(':scope > dialog');
      const trigger = this.querySelector<HTMLElement>(':scope > .panel-trigger');
      if (trigger.contains(event.target as Node)) {
        if (!this.dispatchEvent(new CustomEvent('panel-opening', {bubbles:true, cancelable:true}))) return;
        const title = sheet.querySelector('h2');
        title.textContent = this.dataset.title || trigger.textContent.trim();
        sheet.setAttribute('aria-label',title.textContent);
        const pageTop = window.scrollY;
        sheet.addEventListener('close', () => {
          if (!trigger.isConnected || sheet.open) return;
          trigger.focus({preventScroll:true});
          window.scrollTo({top:pageTop, behavior:'instant'});
        }, {once:true});
        sheet.showModal();
        sheet.querySelector<HTMLElement>('.sheet-body').scrollTop = 0;
        title.focus({preventScroll:true});
      } else if ((event.target as Element).closest<HTMLElement>('[data-panel-close]') || event.target === sheet && event.clientX < sheet.getBoundingClientRect().left) {
        sheet.close();
        trigger.focus({preventScroll:true});
      }
    });
  }
});

// A validation error can belong to a secondary section of the pathway form.
document.addEventListener('invalid', event => {
  if ((event.target as HTMLInputElement).form?.querySelector(':invalid') !== event.target) return;
  const sheet = (event.target as Element).closest<HTMLDialogElement>('.side-sheet');
  if (sheet && !sheet.open) (sheet.previousElementSibling as HTMLElement).click();
}, true);
