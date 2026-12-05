import {countryLabel} from './countries.ts';
import {escape} from './ui.ts';

const number = new Intl.NumberFormat();
const dayLabel = new Intl.DateTimeFormat('en',{weekday:'short',timeZone:'UTC'});
const dateLabel = new Intl.DateTimeFormat('en',{day:'numeric',month:'short',timeZone:'UTC'});
const sum = (days,key) => days.reduce((total,day)=>total+day[key],0);

function trend(title,key,days) {
  const week=days.slice(7);
  const total=sum(week,key);
  const difference=total-sum(days.slice(0,7),key);
  const change=difference ? number.format(Math.abs(difference))+' '+(difference>0?'more':'fewer') : 'No change';
  const peak=Math.max(1,...week.map(day=>day[key]));
  const bars=week.map(day=>{
    const date=new Date(day.day+'T00:00:00Z');
    const height=Math.round(54*day[key]/peak);
    return `<li aria-label="${dateLabel.format(date)}, ${day[key]}">
      <span>${number.format(day[key])}</span><svg aria-hidden="true" width="22" height="54" viewBox="0 0 22 54"><rect y="${54-height}" width="22" height="${height}"/></svg>
      <small>${dayLabel.format(date)}</small></li>`;
  }).join('');
  return `<section class="stat-chart ${key}"><h3>${title}</h3><p><strong>${number.format(total)}</strong> <span>${change} vs previous 7 days</span></p><ol>${bars}</ol></section>`;
}

export function statisticsPage(stats) {
  const cards=[['Registered users',stats.accounts],['Current subscribers',stats.subscribers],
    ['Users with applications',stats.preparing],['Saved applications',stats.applications]];
  const week=stats.days.slice(7);
  const range=dateLabel.format(new Date(week[0].day))+' to '+dateLabel.format(new Date(week[6].day));
  return `<dl class="stat-cards">${cards.map(([label,value])=>`<div><dt>${label}</dt><dd>${number.format(value)}</dd></div>`).join('')}</dl>
    <header><h2>Weekly activity</h2><small>${range} · UTC · Today so far</small></header>
    <div class="stat-charts">${trend('New users','signups',stats.days)}${trend('Applications created and still saved','saves',stats.days)}</div>
    <section class="stat-ranking"><h2>Most saved pathways</h2>${stats.pathways.length ? `<table aria-label="Top five pathways by current saved applications">
      <thead><tr><th>Pathway</th><th>Destination</th><th>Applications</th></tr></thead><tbody>
      ${stats.pathways.map(row=>`<tr><th scope="row">${escape(row.title)}</th><td>${escape(countryLabel(row.country))}</td><td>${number.format(row.saves)}</td></tr>`).join('')}
      </tbody></table>` : '<p>No saved applications yet.</p>'}</section>`;
}
