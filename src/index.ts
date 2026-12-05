import deployment from '../cloudflare.deploy.json' with {type:'json'};
import {providersAdmin} from './service-prices.ts';
import {serviceRoute,sendRefunds} from './service-orders.ts';
import {beginImports,advanceImports} from './visa-catalogue.ts';
import {localMatches} from './local-matches.ts';
import {serviceWork,opaigeWebhook} from './service-work.ts';
import {registeredUsers} from './registered-users.ts';
import {adminActionLog,auditAdminAction} from './admin-actions.ts';
import {canOpenPage} from './staff-pages.ts';
import {deliverMilestones} from './analytics.ts';
import type { Env } from './env.ts';
import {pathwayImage,migratePathwayImages} from './pathway-images.ts';
import {applicationSupport,supportDesk} from './application-support.ts';
import {translatePage} from './translation.ts';
import {documentTags} from './document-tags.ts';
import {policyState,acceptPolicies} from './policies.ts';
import {researchJobs} from './research-job.ts';
export {ResearchJob} from './research-job.ts';
import {researchRoute} from './research.ts';
import countryCatalog from './countries.json' with { type: 'json' };
import { saveQuiz, quizInsights } from './quiz.ts';
import {securityHeaders} from './security-headers.ts';
import { auth, getUser, googleEnabled } from './auth.ts';
import { backoffice, directory } from './directory.ts';
import { cleanup, deleteApplication, documentRoute, upload } from './documents.ts';
import { body, first, HttpError, json } from './http.ts';
import { memberPhoto, maintainPhotos } from './profile-photos.ts';
import { memberProfile, changePassport, saveIdentity } from './profile.ts';
import { createPlan, listPlans, planDetails, refreshPlan, setNote, setCheck, updates } from './plans.ts';

import { myReviews, readReview, requestValidation, staffRoute } from './staff.ts';
import { guestIdentity, openPathway, chooseApplication } from './access.ts';
import { billing, webhook, processEvents } from './billing.ts';

// Keep the deployed Durable Object class available while old alarms drain.
export { RetiredValidation as WeeklyValidation } from './limits.ts';
export { ActionLimits } from './limits.ts';

const uuid = '[0-9a-f-]{36}';
const planPath = new RegExp('^/api/plans/(' + uuid + ')(?:/(refresh|choose|notes|notes/[a-z0-9-]+|checks/([a-z0-9-]+)|documents/([a-z0-9-]+)))?$');
const documentPath = new RegExp('^/api/documents(?:/(' + uuid + '))?$');
const updatePath = new RegExp('^/api/updates(?:/(' + uuid + ')/seen)?$');

async function route(request: Request, env: Env, url: URL, ctx: ExecutionContext) {
  const { pathname: path } = url;
  const { method } = request;
  if (method === 'GET' || method === 'HEAD') {
    if (path === '/backoffice' || path === '/backoffice/') return new Response(null, { status: 302, headers: { Location: '/#/admin' } });
    const image = path.match(/^\/pathway-images\/([0-9a-f]{64})\.jpg$/);
    if (image) return pathwayImage(request,env,image[1],ctx);

  }
  if (path === '/api/health' && method === 'GET') {
    await env.DB.prepare('SELECT id FROM pathways LIMIT 1').first();
    return json({ ok: true });
  }
  if (path === '/api/countries' && method === 'GET') return json(countryCatalog);
  if (path === '/api/pathways' && method === 'GET') return directory(request,env,ctx);
  if (!path.startsWith('/api/')) throw new HttpError(404, 'Page not found.');
  if (path==='/api/webhooks/opaige' && method==='POST') return opaigeWebhook(request,env);
  if (path === '/api/webhooks/bachs' && method === 'POST') return webhook(request,env,ctx);
  if (!['GET', 'HEAD'].includes(method) && request.headers.get('Origin') !== url.origin) {
    throw new HttpError(403, 'Open this action from VisaCompass.');
  }
  if (path==='/api/translate' && method==='POST') return translatePage(request,env);
  if (path.startsWith('/api/auth/')) return auth(request, env, url);
  const reviewsRequest = path === '/api/my-reviews' && method === 'GET';
  const user = await getUser(request, env, url, reviewsRequest);
  if (path.startsWith('/api/admin/')) {
    const section = path.split('/')[3];
    const page = ({'welcome-quiz':'insights',invites:'team',countries:'pathways'})[section] || section;
    return auditAdminAction(env,user,page,request,url,async()=>{
      if (!canOpenPage(user,page)) throw new HttpError(user ? 403 : 401,'You do not have access to this backoffice page.');
      if (!['GET','HEAD'].includes(method) && (await policyState(env,'user:'+user.id)).pending.length)
        throw new HttpError(428,'Accept the notices at the bottom of the page before making this change.');
      if (section==='providers') return providersAdmin(request,env,ctx);
      if (section==='actions' && method==='GET') return adminActionLog(env,url);
      if (section==='welcome-quiz' && method==='GET') return quizInsights(env,user);
      if (section==='billing') return billing(request,env,user,url);
      if (section==='users' && method==='GET') return registeredUsers(env,url);
      if (section==='support') return supportDesk(request,env,user,path);
      if (section==='pathways') return backoffice(request,env,path,method,user);
      if (path==='/api/admin/research/job') return researchJobs(request,env,user);
      if (section==='research' || section==='statistics') return researchRoute(request,env,user,url);
      return staffRoute(request,env,user,url);
    });
  }
  const guest = guestIdentity(request);
  const subject = user ? 'user:'+user.id : 'visitor:'+guest.id;
  if (path === '/api/policies/accept' && method === 'POST') return acceptPolicies(request,env,subject,!user && guest.cookie);
  if (path === '/api/session' && method === 'GET') {
    const legacy = !user && Boolean(await first(env.DB,"SELECT 1 FROM passkey_accounts a JOIN users u ON u.id=a.user_id WHERE u.email='' LIMIT 1"));
    const response = json({user,mixpanelToken:env.MIXPANEL_PROJECT_TOKEN,translationEnabled:Boolean(env.GOOGLE_TRANSLATE_API_KEY),policies:await policyState(env,subject),documentTags,google:googleEnabled(env),email:Boolean(env.RESEND_API_KEY && env.RESEND_FROM_EMAIL),legacy});
    if (!user && guest.cookie) response.headers.set('Set-Cookie',guest.cookie);
    return response;
  }
  if (path === '/api/welcome-quiz' && method === 'POST') return saveQuiz(request,env,guest);
  const detail = path.match(/^\/api\/pathways\/([a-z0-9-]{3,70})\/open$/);
  if (detail && method === 'POST') {
    const response = json(await openPathway(env,user,detail[1],guest));
    if (!user && guest.cookie) response.headers.set('Set-Cookie',guest.cookie);
    return response;
  }
  if (user && !['GET','HEAD'].includes(method) && path !== '/api/billing/portal' && (await policyState(env,subject)).pending.length) {
    throw new HttpError(428,'Accept the notices at the bottom of the page before making this change.');
  }
  if (path.startsWith('/api/billing/')) return billing(request,env,user,url);
  if (!user) throw new HttpError(401, 'Sign in to access your workspace.');
  const services=path.match(/^\/api\/plans\/([a-f0-9-]{36})\/services$/);
  if(services) return serviceRoute(request,env,user,services[1]);
  if(path==='/api/profile/matches') return localMatches(request,env,user);
  if (path === '/api/profile' && method === 'GET') return memberProfile(env,user);
  if (path === '/api/profile' && method === 'PATCH') return saveIdentity(request,env,user);
  if (path === '/api/profile/photo' && method === 'GET') return memberPhoto(env,user);
  const passport = path.match(/^\/api\/profile\/passports\/([A-Z]{2})$/);
  if (passport && ['PUT','DELETE'].includes(method)) return changePassport(request,env,user,passport[1]);
  if (path === '/api/notifications/count' && method === 'GET') {
    return json(await first(env.DB,`SELECT
      (SELECT count(*) FROM validation_requests WHERE user_id=?1 AND state!='open' AND seen=0) +
      (SELECT count(*) FROM plans s JOIN pathway_updates u ON u.pathway_id=s.pathway_id AND u.created_at>=s.created_at
        WHERE s.user_id=?1 AND NOT EXISTS (SELECT 1 FROM read_updates r WHERE r.update_id=u.id AND r.user_id=?1)) AS unread`,user.id));
  }
  if (reviewsRequest) return myReviews(env,user,request);
  const reviewRead=path.match(/^\/api\/my-reviews\/([a-f0-9-]{36})\/seen$/);
  if (reviewRead && method==='POST') return readReview(env,user,reviewRead[1]);
  const requestPath = path.match(/^\/api\/pathways\/([a-z0-9-]{3,70})\/validation-requests$/);
  if (requestPath && method === 'POST') return requestValidation(request, env, user, requestPath[1]);
  if (path === '/api/plans' && method === 'GET') return listPlans(env, user);
  if (path === '/api/plans' && method === 'POST') {
    const { pathwayId, passport } = await body(request);
    if (typeof pathwayId !== 'string' || !/^[a-z0-9-]{3,70}$/.test(pathwayId)) throw new HttpError(400, 'Choose a pathway.');
    return createPlan(env, user, pathwayId, passport);
  }
  const support=path.match(/^\/api\/plans\/([a-f0-9-]{36})\/support$/);
  if (support) return applicationSupport(request,env,user,support[1]);
  const plan = path.match(planPath);
  if (plan) {
    const [, id, action, check, document] = plan;
    if (!action && method === 'DELETE') return deleteApplication(env,user,id,ctx);
    if (!action && method === 'GET') return planDetails(env,user,id,url.searchParams.get('include')==='support');
    if (action === 'refresh' && method === 'POST') return refreshPlan(env, user, id, request.headers.get('Content-Type')?.startsWith('application/json') ? (await body(request)).passport : undefined);
    if (action === 'choose' && method === 'POST') return chooseApplication(env,user,id);
    if (action === 'notes' && method === 'PUT') return setNote(env,user,id,null,(await body(request)).note);
    if (action?.startsWith('notes/') && method === 'PUT') return setNote(env,user,id,action.slice(6),(await body(request)).note);
    if (check && method === 'PUT') {
      const { complete } = await body(request);
      if (typeof complete !== 'boolean') throw new HttpError(400, 'Choose a checklist status.');
      return setCheck(env, user, id, check, complete);
    }
    if (document && method === 'POST') return upload(request, env, user, id, document);
  }
  const doc = path.match(documentPath);
  if (doc && (method === 'GET' || method === 'DELETE' || method === 'PATCH')) return documentRoute(env, user, method, doc[1],request);
  const update = path.match(updatePath);
  if (update && (update[1] ? method === 'POST' : method === 'GET')) return updates(env, user, update[1]);
  throw new HttpError(404, 'This action was not found.');
}

export default {
  async fetch(request, env, ctx) {
    let response;
    try {
      response = await route(request, env, new URL(request.url), ctx);
    } catch (error) {
      if (error instanceof HttpError) response = json({ error: error.message, ...error.details }, error.status);
      else {
        console.error('Request failed', { method: request.method, error: error.name });
        response = json({ error: 'VisaCompass could not complete this request. Please try again.' }, 500);
      }
    }
    for (const [name,value] of Object.entries(securityHeaders)) response.headers.set(name,value);
    if (!response.headers.has('Cache-Control')) response.headers.set('Cache-Control', 'private, no-store');
    return response;
  },
  scheduled(event, env, ctx) {
    if (event.cron === deployment.billingCron) {
      ctx.waitUntil(processEvents(env).then(()=>serviceWork(env)));
      ctx.waitUntil(sendRefunds(env));
      ctx.waitUntil(advanceImports(env));
      ctx.waitUntil(deliverMilestones(env));
    }
    else if(event.cron===deployment.cleanupCron) {
      ctx.waitUntil(beginImports(env));
      ctx.waitUntil(cleanup(env));
      ctx.waitUntil(maintainPhotos(env));
      ctx.waitUntil(migratePathwayImages(env));
    }
  }
} satisfies ExportedHandler<Env>;
