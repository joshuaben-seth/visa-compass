import catalog from '../src/countries.json';
import {searchablePicker} from './ui.ts';

export const countryOptions = catalog.map(c=>[c.code,c.name]);
const names=new Map(catalog.map(c=>[c.code,c.name]));
const codes=new Map(catalog.map(c=>[c.name,c.code]));

function flag(code:string) {
  return /^[A-Z]{2}$/.test(code) ? String.fromCodePoint(...Array.from(code,c=>127397+c.charCodeAt(0))) : '';
}

export function countryLabel(value:string,name?:string) {
  const code=codes.get(value) || value;
  return [flag(code),name || names.get(code) || value].filter(Boolean).join(' ');
}

export function countryPicker(name:string,choices:string[][],selected:string[],placeholder:string,multiple=false) {
  return searchablePicker(name,choices,selected,{placeholder,multiple,noun:'countries',symbol:flag});
}
