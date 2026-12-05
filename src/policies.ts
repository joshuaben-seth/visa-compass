import type { Env } from './env.ts';
import {body,rows,json,HttpError} from './http.ts';

const versions = {cookies:'1',terms:'1'};

export async function policyState(env: Env,subject: string) {
  const records = await rows(env.DB,'SELECT policy,version FROM policy_acceptances WHERE subject=?',subject);
  const pending = Object.keys(versions).filter(key=>!records.some(row=>row.policy===key && row.version===versions[key]));
  return {versions,pending};
}

export async function acceptPolicies(request: Request,env: Env,subject: string,guestCookie) {
  const {accepted} = await body(request);
  if (!accepted || typeof accepted !== 'object' || !Object.keys(accepted).length ||
      Object.entries(accepted).some(([key,value])=>!Object.hasOwn(versions,key) || versions[key]!==value))
    throw new HttpError(400,'Review the current notices and confirm your choices.');
  await env.DB.batch(Object.entries(accepted).map(([key,version])=>env.DB.prepare(
    'INSERT OR IGNORE INTO policy_acceptances(subject,policy,version) VALUES(?,?,?)').bind(subject,key,version)));
  const response=json(await policyState(env,subject));
  if (guestCookie) response.headers.set('Set-Cookie',guestCookie);
  return response;
}
