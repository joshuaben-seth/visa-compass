import type {Env} from '../src/env.ts';
import {advanceImports,beginImports} from '../src/visa-catalogue.ts';
import {serviceWork} from '../src/service-work.ts';
import {processEvents} from '../src/billing.ts';
import {sendRefunds} from '../src/service-orders.ts';
import './build.ts';
import {deliverMilestones} from '../src/analytics.ts';
import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { prepareLocal, startLocal } from './runtime.ts';

if (existsSync('.env')) loadEnvFile('.env');
const port = Number(process.env.PORT ?? 8788);
const bindings = {};
for (const name of ['IMMIGRATIONOK_API_KEY','IMMIGRATIONOK_DESTINATIONS','SHERPA_API_KEY','OPAIGE_API_KEY','OPAIGE_WEBHOOK_SECRET','BACHS_SERVICE_CHECKOUT_VERIFIED','MIXPANEL_PROJECT_TOKEN','GOOGLE_TRANSLATE_API_KEY','OPENROUTER_API_KEY', 'APP_ORIGIN', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'BACHS_MODE', 'BACHS_API_KEY', 'BACHS_WEBHOOK_SECRET', 'BACHS_RECURRING_CURRENCIES', 'RESEND_API_KEY', 'RESEND_FROM_EMAIL']) {
  if (process.env[name]) bindings[name] = process.env[name];
}
const runtime = startLocal({ port, persist: process.env.LOCAL_STATE_DIR || true, bindings });
try {
  const url = await runtime.ready;
  const database = await prepareLocal(runtime);
  const env={...bindings,DB:database,DOCUMENTS:await runtime.getR2Bucket('DOCUMENTS')} as unknown as Env;
  let lastCatalogueDay=new Date().toISOString().slice(0,10),running=false;
  const timer=setInterval(async()=>{
    if(running) return;
    running=true;
    try {
      const day=new Date().toISOString().slice(0,10);
      if(day!==lastCatalogueDay) {await beginImports(env);lastCatalogueDay=day;}
      else await advanceImports(env);
      await processEvents(env);
      await Promise.all([sendRefunds(env),serviceWork(env),deliverMilestones(env)]);
    } catch {console.error('Local background work will retry in five minutes.');}
    finally {running=false;}
  },300_000);
  console.log('VisaCompass is running at ' + url.origin);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => { clearInterval(timer); await runtime.dispose(); });
} catch (error) {
  await runtime.dispose();
  throw error;
}
