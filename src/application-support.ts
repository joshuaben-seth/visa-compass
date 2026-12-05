import type { Env } from './env.ts';
import type { Member } from './types.ts';
import {unpackReview as unpack,supportQueries,supportData} from './support-data.ts';
import {body,first,HttpError,json,rows,text,write} from './http.ts';
import {ownerPlan,planDocuments} from './plans.ts';
import {documentRoute} from './documents.ts';

const month="strftime('%Y-%m','now')";
export async function applicationSupport(request: Request,env: Env,user: Member,planId: string) {
  const plan=await ownerPlan(env,user,planId);
  if (request.method==='GET') {
    return json(supportData(await env.DB.batch(supportQueries(env.DB,user.id,plan.id))));
  }
  if (request.method!=='POST') throw new HttpError(405,'Unsupported action.');
  const input=await body(request);
  if (input.kind==='enquiry') {
    const message=text(input.message ?? '',1000,'Enquiry',false);
    await write(env.DB,'INSERT OR IGNORE INTO processing_enquiries(plan_id,message) VALUES (?,?)',planId,message);
    return json({submitted:true});
  }
  throw new HttpError(409,'Open a review quote and pay through Bachs.');
}

export async function supportDesk(request: Request,env: Env,user: Member,path: string) {
  if (user?.role!=='admin') throw new HttpError(user?403:401,'Administrator access required.');
  const [section,id,file]=path.split('/').slice(4);
  if (!section && request.method==='GET') {
    const [settings,reviews,enquiries,usage]=await Promise.all([
      first(env.DB,'SELECT * FROM review_settings'),
      rows(env.DB,`SELECT r.*,json_extract(p.snapshot,'$.title') AS title,u.email FROM document_reviews r JOIN plans p ON p.id=r.plan_id JOIN users u ON u.id=r.user_id ORDER BY r.state='complete',r.created_at DESC`),
      rows(env.DB,`SELECT e.*,json_extract(p.snapshot,'$.title') AS title,u.email FROM processing_enquiries e JOIN plans p ON p.id=e.plan_id JOIN users u ON u.id=p.user_id ORDER BY e.created_at DESC`),
      first(env.DB,'SELECT count(*) AS total FROM document_reviews WHERE strftime(\'%Y-%m\',created_at)='+month)
    ]);
    return json({settings,reviews:reviews.map(unpack),enquiries,usage});
  }
  if (section==='settings' && request.method==='PUT') {
    const {fee,currency}=await body(request);
    if (!Intl.supportedValuesOf('currency').includes(currency)) throw new HttpError(400,'Choose a supported currency.');
    const digits=new Intl.NumberFormat('en',{style:'currency',currency}).resolvedOptions().maximumFractionDigits;
    if (fee!=='' && (typeof fee!=='string'||!/^\d{1,8}(?:\.\d{1,3})?$/.test(fee)||Number(fee)<=0||(fee.split('.')[1]?.length || 0)>digits)) throw new HttpError(400,'Enter a positive price in the selected currency or leave it empty.');
    await write(env.DB,'UPDATE review_settings SET allowance=0,fee=?,currency=? WHERE id=1',fee===''?null:Number(fee).toFixed(digits),currency);
    return json({saved:true});
  }
  if (section==='enquiries' && request.method==='PUT') {
    const reply=text((await body(request)).reply,2000,'Reply');
    const result=await write(env.DB,'UPDATE processing_enquiries SET reply=? WHERE plan_id=?',reply,id);
    if (!result.meta.changes) throw new HttpError(404,'Enquiry unavailable.');
    return json({saved:true});
  }
  const review=section==='reviews' && id && await first(env.DB,'SELECT * FROM document_reviews WHERE id=?',id);
  if (!review) throw new HttpError(404,'Review unavailable.');
  const files=JSON.parse(review.files);
  if (file && request.method==='GET' && files.some(d=>d.id===file))
    return documentRoute(env,{id:review.user_id},'GET',file,request);
  if (file || request.method!=='PUT') throw new HttpError(404,'Review action unavailable.');
  const input=await body(request,120000);
  if(input.received) throw new HttpError(409,'Payment is confirmed through Bachs.');
  if (!['queued','legacy_payment'].includes(review.state)) throw new HttpError(409,'This review is not awaiting feedback.');
  const feedback=Object.fromEntries(files.map(d=>[d.id,text(input.feedback?.[d.id],2000,'Feedback for '+d.name)]));
  const [result]=await env.DB.batch([
    env.DB.prepare("UPDATE document_reviews SET state='complete',feedback=? WHERE id=? AND state IN ('queued','legacy_payment')").bind(JSON.stringify(feedback),id),
    env.DB.prepare("UPDATE service_orders SET state='complete' WHERE id=? AND state='staff_queue'").bind(id)
  ]);
  if (!result.meta.changes) throw new HttpError(409,'This review has already been completed.');
  return json({saved:true});
}
