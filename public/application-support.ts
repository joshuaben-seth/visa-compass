import {documentPreview,sidePanel,area,checkbox,control,escape,field,input,option,select,submit} from './ui.ts';

const statuses={queued:'Awaiting document review',payment:'Awaiting payment confirmation',complete:'Review complete',legacy_payment:'Previous payment under review. Contact the team about this request.'};
const privateText=value=>`<span translate="no">${escape(value)}</span>`;
const feeLabel=r=>r.free ? 'Free review' : escape(r.currency+' '+r.fee);

export function supportPanel({terms,reviews,enquiry},documents: {id:string;name:string}[]) {
  return `${reviews.length?'<section class="panel flow"><h3>Staff review history</h3>':''}
    ${reviews.map(r=>sidePanel(`${statuses[r.state]} · ${feeLabel(r)}`,`
      <ul class="files">${r.files.map(d=>`<li>${documentPreview(d)}${r.feedback[d.id]?`<p class="note-text">${privateText(r.feedback[d.id])}</p>`:''}</li>`).join('')}</ul>`)).join('')}
    ${reviews.length?'</section>':''}
    <section class="panel flow"><h3>Processing help</h3>
    ${enquiry?`<strong>${enquiry.reply?'Team reply':'Enquiry received'}</strong><p>${privateText(enquiry.reply || enquiry.message)}</p>`:sidePanel(`Ask about help with your application`,`
    <form class="flow" id="processing-enquiry"><p>Tell us where you need help. We can explore trusted partner options and discuss availability and pricing with you.</p>
    ${field('What would you like help with?','message',area('message','','rows="3" maxlength="1000"'))}${submit('Send enquiry')}</form>`)}</section>`;
}

export function supportDeskPage({settings,reviews,enquiries,usage}) {
  return `<div class="stack"><section class="panel flow"><h2>Document reviews</h2>
    <p>${usage.total} staff reviews this month</p>
    ${sidePanel('Staff review price',`<form id="review-settings" class="flow"><div class="fields">
    ${field('Price per review','fee',input('fee',settings.fee,'inputmode="decimal"'),'','Leave empty to turn off new staff reviews.')}
    ${field('Currency','currency',select('currency',Intl.supportedValuesOf('currency').map(c=>option(c,settings.currency))))}</div>${submit('Save review settings')}</form>`)}</section>
    ${reviews.length?reviews.map(r=>sidePanel(`${escape(r.title)} · ${escape(r.email)} · ${statuses[r.state]}`,`
    <p>${feeLabel(r)} · ${escape(r.created_at)} UTC</p>
    <form class="flow" data-support-review="${r.id}">${r.files.map(d=>`<div class="flow">${documentPreview(d,r.id)}
    ${['queued','legacy_payment'].includes(r.state)?field('Feedback for '+d.name,'feedback-'+d.id,area('feedback-'+d.id,'','required maxlength="2000" rows="2"')):privateText(r.feedback[d.id] || '')}</div>`).join('')}
    ${['queued','legacy_payment'].includes(r.state)?submit('Send document feedback'):''}</form>`,`class="panel"`)).join(''):'<p>No document reviews requested yet.</p>'}
    <section class="panel flow"><h2>Processing enquiries</h2>${enquiries.length?enquiries.map(e=>sidePanel(`${escape(e.title)} · ${escape(e.email)}`,`<p>${privateText(e.message)}</p>
    <form class="flow" data-support-enquiry="${e.plan_id}">${field('Reply to applicant','reply-'+e.plan_id,area('reply-'+e.plan_id,e.reply,'required maxlength="2000" rows="3"'))}${submit('Send reply')}</form>`)).join(''):'<p>No enquiries yet.</p>'}</section></div>`;
}

export async function saveSupportForm(form,fields,api,planId) {
  if (form.id==='processing-enquiry') {
    await api('/plans/'+planId+'/support',{method:'POST',data:{kind:'enquiry',message:fields.get('message')}});
  } else if (form.id==='review-settings') {
    await api('/admin/support/settings',{method:'PUT',data:{fee:fields.get('fee'),currency:fields.get('currency')}});
  } else if (form.dataset.supportReview) {
    const feedback=Object.fromEntries([...fields].map(([key,value])=>[key.slice(9),value]));
    await api('/admin/support/reviews/'+form.dataset.supportReview,{method:'PUT',data:{feedback}});
  } else if (form.dataset.supportEnquiry) {
    await api('/admin/support/enquiries/'+form.dataset.supportEnquiry,{method:'PUT',data:{reply:fields.get('reply-'+form.dataset.supportEnquiry)}});
  } else return false;
  return true;
}
