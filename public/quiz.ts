import { quizSteps } from '../src/quiz-options.ts';
import {LoadingRegions} from './loading.ts';
import {countryLabel,countryPicker} from './countries.ts';
import {field, escape } from './ui.ts';

export function mountQuiz(root, loadPathways: ()=>Promise<import('../src/types.ts').PathwayCard[]>, finish, onStep:(step:number)=>void) {
  let countries: string[][];
  let regions: LoadingRegions;
  const answers = { countries: [] };
  let step = 0;

  function draw(focus) {
    const {key,title,hint,options} = quizSteps[step];
    const currentStep=step;
    regions=new LoadingRegions(()=>root.isConnected && currentStep===step);
    const destinationChoices=()=>field('Destinations','quiz-choice',countryPicker('quiz-choice',[['unsure','I’m open to suggestions'],...countries],answers.countries,'Choose destinations',true));
    const choices = options ? options.map(([value,label])=>
      `<label><input type="radio" name="quiz-choice" value="${escape(value)}" ${answers[key]===value?'checked':''}>${escape(label)}</label>`).join('') : countries ? destinationChoices() :
      regions.region('destinations','Loading destinations',async()=>{
        const cards=await loadPathways();
        countries=[...new Map(cards.map(p=>[p.country_code,p.country]))].sort((a,b)=>a[1].localeCompare(b[1]));
        return destinationChoices();
      });
    root.innerHTML = `<div class="quiz-meta"><span>Question ${step+1} of ${quizSteps.length}</span>
      <button class="text-action" type="button" data-quiz="exit">Skip quiz</button></div>
      <progress aria-label="Question ${step+1} of ${quizSteps.length}" value="${step+1}" max="${quizSteps.length}"></progress>
      <h1 id="quiz-question" tabindex="-1">${escape(title)}</h1>
      ${hint ? '<p class="muted">'+escape(hint)+'</p>' : ''}
      <div class="${options ? 'quiz-choices' : 'quiz-destinations'}" role="group" aria-labelledby="quiz-question">${choices}</div>
      <div class="quiz-actions">${step ? '<button class="text-action" data-quiz="back">Back</button>' : ''}
        <button class="text-action" data-quiz="skip">Skip question</button>
        <button class="button" data-quiz="next">${step === quizSteps.length-1?'Show pathways':'Continue'}</button></div>
      ${step===0 ? '<p class="quiz-note">Your goal and destinations guide your results. Your answers also help us decide what guidance to add.</p>' : ''}`;
    void regions.fill(root).then(()=>{if (root.isConnected && step===currentStep) syncNext();});
    syncNext();
    onStep(step+1);
    if (focus) root.querySelector('h1').focus({preventScroll:true});
  }

  function syncNext() {
    root.querySelector('[data-quiz="next"]').disabled = !root.querySelector('input:checked');
  }

  root.onchange = ({target}) => {
    if (target.name !== 'quiz-choice') return;
    const {key} = quizSteps[step];
    if (key === 'countries') {
      if (target.checked) {
        for (const input of root.querySelectorAll('[name="quiz-choice"]')) {
          if (input !== target && (target.value === 'unsure' || input.value === 'unsure')) input.checked = false;
        }
      }
      target.closest('destination-picker').sync();
      answers.countries = [...root.querySelectorAll('input:checked')].map(input => input.value);
    } else answers[key] = target.value;
    syncNext();
  };
  root.onclick = async event => {
    const button = event.target.closest('button');
    if (button?.dataset.retryRegion==='destinations') {
      event.stopPropagation();
      return regions.fill(root,'destinations');
    }
    const action = button?.dataset.quiz;
    if (!action || root.hasAttribute('aria-busy')) return;
    if (action === 'exit') return finish(null);
    if (action === 'back') { step--; return draw(true); }
    if (action === 'skip') {
      const key = quizSteps[step].key;
      answers[key] = key === 'countries' ? [] : null;
    }
    if (step < quizSteps.length-1) { step++; return draw(true); }
    root.setAttribute('aria-busy','true');
    button.setAttribute('aria-busy','true');
    button.disabled=true;
    try { await finish(answers); } finally {
      root.removeAttribute('aria-busy');
      button.removeAttribute('aria-busy');
      button.disabled=false;
    }
  };
  draw(false);
}

export function insightsMarkup({total,totals}) {
  if (!total) return '<p>No completed quizzes yet.</p>';
  return `<p>${total} completed ${total===1?'quiz':'quizzes'}. Each browser contributes its most recent submission.</p>
    <div class="fields">${quizSteps.map(({label,options},i) => `<section class="panel"><h3>${label}</h3>
      <ul class="files">${totals[i].map(({value,n}) => {
        const name = options?.find(([id]) => id === value)?.[1] ?? ({skipped:'Skipped',unsure:'Open to suggestions'}[value] || (quizSteps[i].key==='countries' ? countryLabel(value) : value));
        return `<li class="row between"><span>${escape(name)}</span><strong>${n}</strong></li>`;
      }).join('')}</ul></section>`).join('')}</div>`;
}
