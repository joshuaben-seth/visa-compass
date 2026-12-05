import { escape, icon, iconButton } from './ui.ts';

let openPicker: Picker;

class Picker extends HTMLElement {
  declare trigger: HTMLButtonElement;
  declare anchor: HTMLElement;
  declare popup: HTMLElement;
  declare observer: ResizeObserver;
  declare minWidth?: number;
  get opened() { return openPicker === this; }
  open() {
    if (this.opened) return;
    openPicker?.close();
    openPicker = this;
    this.popup.showPopover();
    this.trigger.setAttribute('aria-expanded', 'true');
    this.position();
    this.observer = new ResizeObserver(() => this.position());
    this.observer.observe(this.trigger);
  }
  close() {
    if (!this.opened) return;
    openPicker = undefined;
    this.observer.disconnect();
    this.popup.hidePopover();
    this.trigger.setAttribute('aria-expanded', 'false');
    this.trigger.removeAttribute('aria-activedescendant');
  }
  disconnectedCallback() { this.close(); }
  position() {
    if (!this.opened) return;
    const rect = this.anchor.getBoundingClientRect();
    const viewport = window.visualViewport;
    const top = viewport?.offsetTop ?? 0;
    const left = viewport?.offsetLeft ?? 0;
    const width = viewport?.width ?? innerWidth;
    const height = viewport?.height ?? innerHeight;
    const gap = 4, margin = 8;
    const below = top + height - rect.bottom - margin - gap;
    const above = rect.top - top - margin - gap;
    const popup = this.popup;
    const popupWidth = Math.min(Math.max(rect.width, this.minWidth || 0), width - 2 * margin);
    popup.style.width = popupWidth + 'px';
    const flip = below < Math.min(popup.scrollHeight + 2, 320) && above > below;
    popup.style.maxHeight = Math.max(1, Math.min(352, flip ? above : below)) + 'px';
    popup.style.left = Math.max(left + margin, Math.min(rect.left, left + width - popupWidth - margin)) + 'px';
    popup.style.top = (flip ? rect.top - gap - popup.offsetHeight : rect.bottom + gap) + 'px';
  }
}
document.addEventListener('pointerdown', e => {
  if (openPicker && !openPicker.contains(e.target as Node)) openPicker.close();
}, true);
document.addEventListener('focusin', e => {
  if (openPicker && !openPicker.contains(e.target as Node)) openPicker.close();
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && openPicker) {
    e.preventDefault();
    e.stopPropagation();
    const {trigger} = openPicker;
    openPicker.close();
    trigger.focus({preventScroll: true});
  }
}, true);
document.addEventListener('cancel', e => {
  if (openPicker) {
    e.preventDefault();
    const {trigger} = openPicker;
    openPicker.close();
    trigger.focus();
  }
}, true);
document.addEventListener('close', e => {
  if ((e.target as Node).contains(openPicker || null)) openPicker?.close();
}, true);
const reposition = () => openPicker?.position();
window.addEventListener('resize', reposition);
document.addEventListener('scroll', e => {
  if (!openPicker?.popup.contains(e.target as Node)) reposition();
}, true);
window.visualViewport?.addEventListener('resize', reposition);
window.visualViewport?.addEventListener('scroll', reposition);

class GuideSelect extends Picker {
  declare select: HTMLSelectElement;
  declare active: number;
  declare typedAt: number;
  declare query: string;
  declare resetListener: AbortController;
  connectedCallback() {
    if (this.trigger) return;
    this.select = this.querySelector('select');
    this.trigger = this.anchor = this.querySelector('button');
    this.popup = this.querySelector<HTMLElement>('[role=listbox]');
    this.popup.innerHTML = Array.from(this.select.options, (opt, i) =>
      `<div role="option" id="${this.popup.id}-${i}" data-index="${i}"><span>${escape(opt.text)}</span>${icon('check')}</div>`).join('');
    this.sync();
    this.select.addEventListener('change', () => this.sync());
    this.trigger.form?.addEventListener('reset', () => queueMicrotask(() => this.sync()), {signal: (this.resetListener = new AbortController()).signal});
    this.trigger.onclick = () => this.opened ? this.close() : this.expand();
    this.trigger.onkeydown = e => this.key(e);
    this.popup.onpointermove = e => {
      const row = (e.target as Element).closest<HTMLElement>('[role=option]');
      if (row && e.pointerType === 'mouse') this.highlight(Number(row.dataset.index), false);
    };
    this.popup.onmousedown = e => e.preventDefault();
    this.popup.onclick = e => {
      const row = (e.target as Element).closest<HTMLElement>('[role=option]');
      if (row) this.choose(Number(row.dataset.index));
    };
  }
  disconnectedCallback() { super.disconnectedCallback(); this.resetListener?.abort(); }
  sync() {
    const index = this.select.selectedIndex;
    this.trigger.value = this.select.value;
    this.trigger.querySelector<HTMLElement>('.select-value').textContent = this.select.options[index]?.text ?? '';
    this.trigger.disabled = !this.select.options.length || this.select.disabled;
    Array.from(this.popup.children).forEach((row,i) => row.setAttribute('aria-selected', String(i === index)));
  }
  expand() {
    this.open();
    this.highlight(this.select.selectedIndex);
  }
  highlight(index, scroll = true) {
    this.active = Math.max(0, Math.min(index, this.select.length - 1));
    const row = this.popup.children[this.active] as HTMLElement;
    this.popup.querySelector<HTMLElement>('[data-active]')?.removeAttribute('data-active');
    row.dataset.active = '';
    this.trigger.setAttribute('aria-activedescendant', row.id);
    if (scroll) row.scrollIntoView({block: 'nearest'});
  }
  choose(index) {
    const changed = this.select.selectedIndex !== index;
    this.select.selectedIndex = index;
    this.sync();
    this.close();
    this.trigger.focus({preventScroll: true});
    if (changed) this.trigger.dispatchEvent(new Event('change', {bubbles: true}));
  }
  key(e:KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Tab') {
      if (this.opened) this.choose(this.active);
      return;
    }
    if (['Enter',' '].includes(e.key)) {
      e.preventDefault();
      if (this.opened) this.choose(this.active); else this.expand();
      return;
    }
    if (!['Home','End','ArrowDown','ArrowUp'].includes(e.key) && e.key.length !== 1) return;
    e.preventDefault();
    const wasOpen = this.opened;
    if (!wasOpen) this.expand();
    const last = this.select.length - 1;
    if (e.key === 'Home') this.highlight(0);
    else if (e.key === 'End') this.highlight(last);
    else if (e.key.startsWith('Arrow')) {
      if (wasOpen) this.highlight(this.active + (e.key === 'ArrowDown' ? 1 : -1));
    } else {
      const time = performance.now();
      const char = e.key.toLocaleLowerCase();
      this.query = time - (this.typedAt ?? -1000) < 650 ? this.query + char : char;
      this.typedAt = time;
      const prefix = [...this.query].every(c => c === char) ? char : this.query;
      const options = Array.from(this.select.options);
      for (let offset = prefix.length === 1 ? 1 : 0; offset <= options.length; offset++) {
        const i = (this.active + offset) % options.length;
        if (options[i].text.toLocaleLowerCase().startsWith(prefix)) { this.highlight(i); break; }
      }
    }
  }
}
customElements.define('guide-select', GuideSelect);

// The destination menu keeps focusable checkboxes so several countries can be
// chosen without closing the popover. Filtering the rows preserves their state.
export class DestinationPicker extends Picker {
  declare search: HTMLInputElement;
  declare selection: HTMLInputElement;
  declare options: (HTMLInputElement | HTMLButtonElement)[];
  connectedCallback() {
    if (this.trigger) return;
    this.trigger = this.anchor = this.querySelector<HTMLButtonElement>('.select-trigger');
    this.popup = this.querySelector<HTMLElement>('[popover]');
    this.search = this.popup.querySelector<HTMLInputElement>('[type="search"]');
    this.options = [...this.popup.querySelectorAll<HTMLInputElement | HTMLButtonElement>('[data-name]')];
    this.selection = this.querySelector<HTMLInputElement>('[type=hidden]');
    this.minWidth = 264;
    this.trigger.onclick = () => {
      if (this.opened) return this.close();
      this.search.value = '';
      this.filter();
      this.open();
      this.search.focus({preventScroll: true});
    };
    this.search.oninput = () => this.filter();
    this.search.onkeydown = event => {
      if (!['Enter','ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      const first = this.options.find(input => !input.closest<HTMLElement>('.country-option').hidden);
      if (event.key === 'Enter' && this.hasAttribute('single')) {
        first?.click();
        if (first && this.opened) { this.close(); this.trigger.focus(); }
      } else first?.focus();
    };
    // Safari can focus the surrounding main element when a menu button is
    // pressed, dismissing the popover before the option receives its click.
    this.popup.onmousedown = event => {
      if ((event.target as Element).closest('button, label.country-option') && !(event.target instanceof HTMLInputElement)) event.preventDefault();
    };
    this.popup.onchange = () => this.sync();
    this.popup.onclick = event => {
      const target=event.target as Element;
      const row=target.closest<HTMLLabelElement>('label.country-option');
      if (row && !(target instanceof HTMLInputElement)) {
        event.preventDefault();
        row.querySelector('input').click();
        return;
      }
      const choice = target.closest<HTMLButtonElement>('button[data-name]');
      if (!choice && !(event.target as Element).closest<HTMLElement>('[data-done]')) return;
      if (choice) {
        this.selection.value = choice.value;
        this.sync();
        this.selection.dispatchEvent(new Event('change',{bubbles:true}));
      }
      this.close();
      this.trigger.focus({preventScroll:true});
    };
    this.sync();
  }
  filter() {
    const query = this.search.value.trim().toLocaleLowerCase();
    for (const input of this.options) {
      input.closest<HTMLElement>('.country-option').hidden = !input.dataset.name.toLocaleLowerCase().includes(query)
        && !input.value.toLowerCase().includes(query);
    }
    this.popup.querySelector<HTMLElement>('[role="status"]').hidden = this.options.some(input => !input.closest<HTMLElement>('.country-option').hidden);
    this.position();
  }
  sync() {
    if (this.selection) {
      for (const option of this.options) option.setAttribute('aria-pressed',String(option.value === this.selection.value));
    }
    const names = this.options.filter(option => this.selection ? option.value === this.selection.value : (option as HTMLInputElement).checked).map(option => {
      const flag=option.closest('.country-option').querySelector(':scope > [aria-hidden="true"]')?.textContent;
      return [flag,option.dataset.name].filter(Boolean).join(' ');
    });
    const value = this.trigger.querySelector<HTMLElement>('.select-value');
    value.textContent = names.join(', ') || this.dataset.placeholder || 'All countries';
    this.trigger.title = value.textContent;
  }
}
customElements.define('destination-picker', DestinationPicker);

const iso = (day:Date) => [String(day.getFullYear()).padStart(4, '0'), String(day.getMonth()+1).padStart(2,'0'), String(day.getDate()).padStart(2,'0')].join('-');
function parseDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const day = new Date(value + 'T12:00:00');
  return Number.isFinite(day.getTime()) && day.getFullYear() > 0 && iso(day) === value ? day : null;
}
function shiftMonth(date, offset) {
  const next = new Date(date);
  next.setDate(1);
  next.setMonth(next.getMonth() + offset);
  const last = new Date(next);
  last.setMonth(last.getMonth() + 1, 0);
  next.setDate(Math.min(last.getDate(), date.getDate()));
  return next;
}
class GuideDate extends Picker {
  declare input: HTMLInputElement;
  declare day: Date;
  connectedCallback() {
    if (this.trigger) return;
    this.input = this.querySelector('input');
    this.trigger = this.querySelector<HTMLButtonElement>('.icon-button');
    this.anchor = this.querySelector<HTMLElement>('.date-entry');
    this.popup = this.querySelector<HTMLElement>('.calendar');
    this.minWidth = 288;
    this.input.oninput = () => this.input.setCustomValidity(this.input.value && !parseDate(this.input.value) ? 'Enter a valid date as YYYY-MM-DD.' : '');
    this.trigger.onclick = () => {
      if (this.opened) { this.close(); return; }
      this.day = parseDate(this.input.value) || new Date();
      this.draw();
      this.open();
      this.popup.querySelector<HTMLElement>('[tabindex="0"]').focus();
    };
    this.popup.onclick = e => {
      const btn = (e.target as Element).closest('button');
      if (!btn) return;
      if (btn.dataset.month) {
        this.day = shiftMonth(this.day, Number(btn.dataset.month));
        this.draw();
        this.popup.querySelector<HTMLElement>(`[data-month="${btn.dataset.month}"]`).focus();
      } else if (btn.dataset.day) {
        this.input.value = btn.dataset.day;
        this.input.dispatchEvent(new Event('input', {bubbles:true}));
        this.input.dispatchEvent(new Event('change', {bubbles:true}));
        this.close();
        this.trigger.focus();
      }
    };
    this.popup.onkeydown = e => {
      if (!(e.target as HTMLElement).dataset.day) return;
      const shifts = {ArrowLeft:-1, ArrowRight:1, ArrowUp:-7, ArrowDown:7, Home:-(this.day.getDay()+6)%7, End:6-(this.day.getDay()+6)%7};
      if (e.key in shifts) this.day.setDate(this.day.getDate()+shifts[e.key]);
      else if (e.key === 'PageUp' || e.key === 'PageDown') this.day = shiftMonth(this.day, e.key === 'PageUp' ? -1 : 1);
      else return;
      e.preventDefault();
      this.draw();
      this.popup.querySelector<HTMLElement>('[tabindex="0"]').focus();
    };
  }
  draw() {
    const first = new Date(this.day);
    first.setDate(1);
    const rows = [];
    for (let i=0; i<(first.getDay()+6)%7; i++) rows.push('<span></span>');
    const month = first.getMonth();
    while (first.getMonth() === month) {
      const value = iso(first);
      rows.push(`<button type="button" data-day="${value}" aria-label="${first.toLocaleDateString(undefined,{dateStyle:'full'})}" aria-pressed="${value === this.input.value}" tabindex="${value === iso(this.day) ? 0 : -1}">${first.getDate()}</button>`);
      first.setDate(first.getDate()+1);
    }
    this.popup.innerHTML = `<div class="calendar-head">${iconButton('previousMonth','Previous month','data-month="-1"')}
      <strong aria-live="polite">${this.day.toLocaleDateString(undefined,{month:'long',year:'numeric'})}</strong>
      ${iconButton('nextMonth','Next month','data-month="1"')}</div>
      <div class="calendar-days">${['Mo','Tu','We','Th','Fr','Sa','Su'].map(d=>`<small aria-hidden="true">${d}</small>`).join('')}${rows.join('')}</div>`;
    this.position();
  }
}
customElements.define('guide-date', GuideDate);
