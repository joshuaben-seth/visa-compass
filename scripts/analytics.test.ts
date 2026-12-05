import assert from 'node:assert/strict';
import test from 'node:test';
import {screenView,quizStep} from '../public/analytics.ts';

test('public analytics counts visible transitions and joins the signup journey', t=>{
  const events = [];
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(new URL(url).hostname,'api-eu.mixpanel.com');
    events.push(...JSON.parse(options.body));
    return new Response('1');
  });
  const guest = {user:null,google:false,mixpanelToken:'test'};
  screenView({...guest,mixpanelToken:''},'about');
  screenView(guest,'quiz');
  quizStep(guest,1);
  quizStep(guest,1);
  quizStep(guest,2);
  screenView(guest,'explore','','','skipped');
  screenView(guest,'explore');
  screenView(guest,'pathway','canada-study');
  screenView(guest,'sign_up','example-path','pathway_limit');
  screenView(guest,'sign_up','example-path','pathway_limit');
  screenView(guest,'');
  const member = {...guest,user:{id:'member-id'} as NonNullable<import('../src/types.ts').Session['user']>};
  screenView(member,'applications');
  screenView(guest,'explore');
  assert.deepEqual(events.map(row=>row.event),['Screen Viewed','Quiz Step Viewed','Quiz Step Viewed',
    'Screen Viewed','Screen Viewed','Pathway Viewed','Screen Viewed','Access Prompt Shown','Screen Viewed','Screen Viewed']);
  assert.equal(events[3].properties.quiz_outcome,'skipped');
  assert.equal(events[8].properties.$user_id,'member-id');
  assert.equal(events[8].properties.$device_id,events[0].properties.$device_id);
  assert.notEqual(events[9].properties.$device_id,events[0].properties.$device_id);
});
