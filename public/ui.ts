import { createElement, X, BookOpen, ListChecks, Folder, Bell, UserRound, Languages, Landmark, Search, SlidersHorizontal,
  ArrowRight, ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, Check, Info,
  CircleCheck, CircleAlert, TriangleAlert, CalendarDays, Upload, Scaling, Pencil, Trash2 } from 'lucide';

const icons = { close: X, explore: BookOpen, plans: ListChecks, documents: Folder, notifications: Bell, profile: UserRound, language: Languages,
  admin: Landmark, search: Search, filters: SlidersHorizontal, next: ArrowRight, back: ArrowLeft, down: ChevronDown,
  previousMonth: ChevronLeft, nextMonth: ChevronRight, check: Check, info: Info, success: CircleCheck,
  error: CircleAlert, warning: TriangleAlert, calendar: CalendarDays, upload: Upload, resize: Scaling, edit: Pencil, trash: Trash2 };
const glyphs = new Map<string,string>();

export const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[c]);

export function icon(name: string) {
  if (!glyphs.has(name)) glyphs.set(name, createElement(icons[name], {
    class: 'icon', 'stroke-width': 1.75, 'aria-hidden': 'true', focusable: 'false'
  }).outerHTML);
  return glyphs.get(name);
}

export function control(label: string, attributes = '', variant = '', type = 'button') {
  return `<button type="${type}" class="button ${variant}" ${attributes}>${escape(label)}</button>`;
}
export const button = (label: string, action: string, variant?:string) => control(label, `data-action="${action}"`, variant);
export const submit = (label: string, variant?:string) => control(label, '', variant, 'submit');
export const iconButton = (name: string, label: string, attributes = '') =>
  `<button class="icon-button" type="button" aria-label="${escape(label)}" title="${escape(label)}" ${attributes}>${icon(name)}</button>`;
export function documentPreview(doc:{id:string;name:string;mime:string},reviewId?:string) {
  const base = reviewId ? '/api/admin/support/reviews/'+encodeURIComponent(reviewId)+'/' : '/api/documents/';
  const url = escape(base+encodeURIComponent(doc.id));
  const extension = doc.mime==='application/pdf' ? 'PDF' : doc.name.match(/\.([a-z0-9]{1,8})$/i)?.[1].toUpperCase() || 'FILE';
  const thumbnail = doc.mime==='image/jpeg' || doc.mime==='image/png'
    ? `<img class="document-thumbnail" src="${url}?preview=image" alt="" loading="lazy" decoding="async">`
    : `<svg class="document-thumbnail file-glyph" viewBox="0 0 96 80" aria-hidden="true" focusable="false">
        <path d="M23 5h34l16 16v54H23z M57 5v16h16" fill="none" stroke="currentColor" stroke-width="2"/>
        <text x="48" y="54" text-anchor="middle">${escape(extension)}</text></svg>`;
  return `<button type="button" class="button text-action document-name" data-preview-file="${escape(doc.id)}"
    data-document-url="${url}" data-mime="${escape(doc.mime)}" translate="no" aria-haspopup="dialog">
    ${thumbnail}<span class="document-label">${escape(doc.name)}</span></button>`;
}

export const filterButton = (label: string, selected: boolean) =>
  `<button class="filter" type="button" data-category="${escape(label)}" aria-pressed="${selected}">${escape(label)}</button>`;

export function field(label: string, id: string, content: string, css = '', hint = '') {
  return `<div class="field ${css}"><label id="${id}-label" for="${id}">${escape(label)}</label>${content}
    ${hint ? `<small id="${id}-hint">${escape(hint)}</small>` : ''}<small class="field-error" id="${id}-error" hidden></small></div>`;
}
export const input = (name: string, value = '', attributes = '', id = name) =>
  `<input id="${id}" name="${name}" value="${escape(value)}" ${attributes}>`;
export const area = (name: string, value = '', attributes = '', id = name) =>
  `<textarea id="${id}" name="${name}" ${attributes}>${escape(value)}</textarea>`;
export const option = (value: string | number, selected: unknown, label: unknown = value) =>
  `<option value="${escape(value)}"${value === selected ? ' selected' : ''}>${escape(label)}</option>`;
export function select(name: string, options: string[]) {
  return `<guide-select><select name="${name}" hidden>${options.join('')}</select>
    <button id="${name}" type="button" class="select-trigger" role="combobox" aria-labelledby="${name}-label" aria-controls="${name}-options" aria-expanded="false">
      <span class="select-value"></span>${icon('down')}</button>
    <div id="${name}-options" role="listbox" aria-labelledby="${name}-label" class="picker-popup option-list" popover="manual"></div></guide-select>`;
}
export const checkbox = (attributes: string, checked = false) =>
  `<span class="checkbox"><input type="checkbox" ${attributes}${checked ? ' checked' : ''}>${icon('check')}</span>`;
export const searchField = (value: string, label: string) => `<label class="search">${icon('search')}
  ${input('search', value, `type="search" aria-label="${escape(label)}" placeholder="${escape(label)}"` )}</label>`;
export function searchablePicker(name: string,choices: readonly (readonly string[])[],selected: readonly string[],{placeholder,multiple=false,noun,symbol}: {placeholder:string;multiple?:boolean;noun:string;symbol?:(code:string)=>string}) {
  const rows = choices.map(([code, nameLabel]) => {
    const prefix = symbol?.(code) ? `<span aria-hidden="true">${escape(symbol(code))}</span>` : '';
    if (!multiple) return `<button type="button" class="country-option" data-name="${escape(nameLabel)}" value="${escape(code)}" aria-pressed="${selected.includes(code)}">${prefix}${escape(nameLabel)}</button>`;
    return `<label class="country-option">${checkbox(`name="${name}" value="${escape(code)}" data-name="${escape(nameLabel)}"`, selected.includes(code))}
      ${prefix}${escape(nameLabel)}</label>`;
  }).join('');
  return `<destination-picker ${multiple ? '' : 'single'} data-placeholder="${escape(placeholder)}">${multiple ? '' : input(name,selected[0] || '','type="hidden"',name+'-selection')}<button id="${name}" class="select-trigger" type="button" aria-labelledby="${name}-label ${name}-value"
    aria-expanded="false" aria-haspopup="dialog" aria-controls="${name}-popup"><span id="${name}-value" class="select-value"></span>${icon('down')}</button>
    <div id="${name}-popup" class="picker-popup country-menu" popover="manual" role="dialog" aria-labelledby="${name}-label">
    <input type="search" aria-label="Search ${escape(noun)}" placeholder="Search ${escape(noun)}" autocomplete="off">
    <div class="country-options">${rows}<p role="status" class="muted" hidden>No matching ${escape(noun)}.</p></div>
    ${multiple ? '<button type="button" data-done class="button">Done</button>' : ''}</div></destination-picker>`;
}
export const fileField = ({label='File',name='document',required=true,accept='application/pdf,image/png,image/jpeg',hint='PDF, PNG, or JPEG under 1 MB.'} = {}) => field(label, name, `<div class="file-field">
  <input id="${name}" name="${name}" type="file" ${required ? 'required' : ''} accept="${accept}" aria-describedby="${name}-hint">
  <span class="file-trigger">${icon('upload')}Choose file</span><span class="filename" aria-live="polite">No file selected</span></div>`,
  '', hint);

export const dateField = (name: string, value: string, label = 'Source review date') => field(label, name, `<guide-date>
  <div class="date-entry">${input(name, value, 'required placeholder="YYYY-MM-DD" maxlength="10" aria-describedby="' + name + '-hint"')}
  ${iconButton('calendar', 'Choose '+label.toLowerCase(), 'aria-expanded="false" aria-haspopup="dialog"')}</div>
  <div class="picker-popup calendar" role="dialog" aria-label="Choose ${escape(label.toLowerCase())}" popover="manual"></div></guide-date>`,
  '', 'YYYY-MM-DD');

function showFieldError(element: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement) {
  const error = element.closest<HTMLElement>('.field')?.querySelector<HTMLElement>('.field-error');
  if (!error) return;
  const invalid = !element.validity.valid;
  error.hidden = !invalid;
  error.textContent = invalid ? element.validationMessage : '';
  element.setAttribute('aria-invalid', String(invalid));
  const descriptions = (element.getAttribute('aria-describedby') || '').split(' ').filter(id => id && id !== error.id);
  if (invalid) descriptions.push(error.id);
  element.setAttribute('aria-describedby', descriptions.join(' '));
}

document.addEventListener('invalid', event => {
  const element = event.target as HTMLInputElement;
  if (!element.closest<HTMLElement>('.field')?.querySelector<HTMLElement>('.field-error')) return;
  event.preventDefault();
  showFieldError(element);
  if (element.form?.querySelector('input:invalid,textarea:invalid,select:invalid') === element) {
    revealTab(element);
    element.focus();
  }
}, true);
document.addEventListener('input', event => {
  const target = event.target as HTMLInputElement;
  if (target.getAttribute('aria-invalid') === 'true') showFieldError(target);
});
document.addEventListener('change', event => {
  const target = event.target as HTMLInputElement;
  if (target.matches('.file-field input')) {
    target.parentElement.querySelector<HTMLElement>('.filename').textContent = target.files[0]?.name || 'No file selected';
  }
});

// Labels and bodies are rendered templates. Escape data at the call site.
export function sidePanel(label: string, body: string, attributes = '', disabled = false) {
  return `<vc-side-panel ${attributes}>
    <button type="button" class="panel-trigger" aria-haspopup="dialog" ${disabled?'disabled':''}>
      <span>${label}</span>${icon('nextMonth')}</button>
    <dialog class="side-sheet"><header class="modal-header"><h2 tabindex="-1"></h2>
      ${iconButton('close','Close panel','data-panel-close')}</header>
      <div class="sheet-body flow">${body}</div></dialog>
  </vc-side-panel>`;
}

export function tabs(id: string, label: string, sections: [string,string][]) {
  const buttons = sections.map(([name],i)=>control(name,
    `role="tab" id="${id}-tab-${i}" aria-controls="${id}-panel-${i}" aria-selected="${i===0}" tabindex="${i===0 ? 0 : -1}"`,'section-tab'));
  const panels = sections.map(([,content],i)=>
    `<section class="panel" role="tabpanel" id="${id}-panel-${i}" aria-labelledby="${id}-tab-${i}" ${i===0 ? '' : 'hidden'}>${content}</section>`);
  return `<vc-tabs><div class="section-tabs" role="tablist" aria-label="${escape(label)}">${buttons.join('')}</div>${panels.join('')}</vc-tabs>`;
}

class SectionTabs extends HTMLElement {
  constructor() {
    super();
    this.addEventListener('click',event=>{
      const tab = (event.target as Element).closest<HTMLButtonElement>('[role="tab"]');
      if (tab) this.activate(tab);
    });
    this.addEventListener('keydown',event=>{
      const tab = (event.target as Element).closest<HTMLButtonElement>('[role="tab"]');
      if (!tab) return;
      const buttons = [...this.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
      const index = buttons.indexOf(tab);
      const next = {ArrowLeft:(index+buttons.length-1)%buttons.length,ArrowRight:(index+1)%buttons.length,Home:0,End:buttons.length-1}[event.key];
      if (next===undefined) return;
      event.preventDefault();
      this.activate(buttons[next]);
      buttons[next].focus();
    });
  }
  activate(tab: HTMLButtonElement) {
    for (const button of this.querySelectorAll<HTMLButtonElement>('[role="tab"]')) {
      const selected = button===tab;
      button.setAttribute('aria-selected',String(selected));
      button.tabIndex = selected ? 0 : -1;
      this.querySelector<HTMLElement>('#'+button.getAttribute('aria-controls')).hidden = !selected;
    }
  }
}
customElements.define('vc-tabs',SectionTabs);

export function revealTab(element: HTMLElement) {
  const panel = element.closest<HTMLElement>('[role="tabpanel"]');
  const tabs = panel?.closest<SectionTabs>('vc-tabs');
  if (tabs && panel.hidden) tabs.activate(tabs.querySelector('#'+panel.getAttribute('aria-labelledby')));
}

export function dataTable(headers:string[], rows:string[][],caption:string) {
  return `<div class="member-table-wrap"><table class="member-table" aria-label="${escape(caption)}"><thead><tr>${headers.map(h=>'<th scope="col">'+escape(h)+'</th>').join('')}</tr></thead>
    <tbody>${rows.map(cells=>'<tr>'+cells.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`;
}
