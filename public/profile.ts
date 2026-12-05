import {documentPreview,escape,field,submit,control,fileField,icon} from './ui.ts';
import {countryLabel,countryPicker} from './countries.ts';

type PortfolioPathway = {id:string;title:string;country:string;category:string};
interface Portfolio {
  name:string; photo:string|null; created_at:string; viewed:number; files:number;
  passports:string[];
  passportFiles:{country_code:string;id:string|null;name:string|null;mime:string|null}[];
  history:(PortfolioPathway & {last_viewed:number})[];
  suggestions:(PortfolioPathway & {passport_match:number;interest_match:number})[];
}
interface Application {id:string;snapshot:PortfolioPathway;complete:number;total:number}

export const passportFileField = () => fileField({name:'passport-file',label:'Passport copy',hint:'PDF, JPG or PNG up to 10 MB. Saved in Documents for use on passport checklist steps.'});

export function portfolio(profile:Portfolio, plans:Application[], countries:{code:string;name:string}[],email:string) {
  const names = new Map(countries.map(c=>[c.code,c.name]));
  const choices = countries.filter(c=>!profile.passports.includes(c.code)).map(c=>[c.code,c.name]);
  const formatDate = new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',year:'numeric'});
  const monthYear = new Intl.DateTimeFormat(undefined,{month:'long',year:'numeric'});
  const initials = profile.name.trim().split(/\s+/).filter(Boolean).slice(0,2).map(part=>Array.from(part)[0]).join('');
  const item = (href:string,title:string,caption:string) => `<li><a class="source" href="#/${href}">${escape(title)}</a><p class="muted">${escape(caption)}</p></li>`;
  const list = (items:string[],empty:string) => items.length ? '<ul class="files">'+items.join('')+'</ul>' : '<p class="muted">'+empty+'</p>';
  const form = field('Issuing country','passport-country',countryPicker('passport-country',choices,[],'Choose a country'))+passportFileField();
  const held = profile.passportFiles.map(doc=>{
    const code=escape(doc.country_code);
    return `<li class="passport-record"><div><strong>${escape(countryLabel(code))}</strong></div>
      <div class="row">${doc.id ? documentPreview(doc) : control('Upload copy',`data-attach-passport="${code}"`,'button-outline')}
      ${control('Remove',`data-remove-passport="${code}" aria-label="Remove ${escape(names.get(code) || code)} from profile"`,'text-action')}</div></li>`;
  });
  const steps=plans.reduce((n,p)=>n+p.complete,0);
  const stats=[[profile.viewed,'Pathways viewed'],[plans.length,'Open applications'],[steps,'Steps completed'],[profile.files,'Saved documents']];
  return `<header class="profile-cover"><div class="profile-avatar" aria-hidden="true">${profile.photo ? `<img src="${escape(profile.photo)}" alt="">` : escape(initials) || icon('profile')}</div>
    <div class="profile-heading"><h1 translate="no">${escape(profile.name) || 'Your profile'}</h1><p translate="no">${escape(email)}</p><small>Member since ${monthYear.format(new Date(profile.created_at))}</small></div>
    ${control('Edit profile',`data-edit-profile data-name="${escape(profile.name)}"`,'button-outline')}</header>
    <dl class="profile-stats">${stats.map(([value,label])=>`<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>
    <div class="profile-columns"><div class="stack">
    <section class="profile-section"><h2>Applications in progress</h2>
      ${list(plans.map(p=>`<li class="application-progress"><div class="row between"><a class="source" href="#/plan/${escape(p.id)}">${escape(p.snapshot.title)}</a><small>${escape(countryLabel(p.snapshot.country))}</small></div>
      <progress aria-label="Completed steps" value="${p.complete}" max="${p.total || 1}"></progress><small>${p.complete} of ${p.total} steps complete</small></li>`),'Start a checklist to track your application here. <a class="source" href="#/explore">Explore pathways</a>')}</section>
    <section class="profile-section"><h2>Recently considered</h2>
      ${list(profile.history.map(p=>item('pathway/'+p.id,p.title,countryLabel(p.country)+' · Viewed '+formatDate.format(p.last_viewed))),'The pathways you open while signed in appear here.')}</section></div>
    <div class="stack"><section class="profile-section passport-section"><h2>My passports</h2>
      ${held.length ? '<ul class="files">'+held.join('')+'</ul>'+(choices.length ? control('Add another passport','data-add-another','button-outline')+'<template id="passport-fields">'+form+'</template>' : '') : '<form id="add-passport" class="flow">'+form+'<div>'+submit('Save passport')+'</div></form>'}</section>
    <section class="profile-section"><h2>Suggested pathways</h2>
      ${list(profile.suggestions.map(p=>item('pathway/'+p.id,p.title,countryLabel(p.country)+' · '+p.category+' · '+(p.passport_match?'Passport listed in pathway guidance':p.interest_match?'Based on recent views. Check passport requirements.':'Check passport requirements'))),'You have explored all current suggestions. <a class="source" href="#/explore">Browse all pathways</a>')}</section>
    </div></div>`;
}
