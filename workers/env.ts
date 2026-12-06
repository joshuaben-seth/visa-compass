import { type ResearchJob } from '@/routes/api/research/helpers/research-job.ts';
import { type ActionLimits } from './action-limits.ts';

export interface Env {
  DB: D1Database;
  DOCUMENTS: R2Bucket;
  ACTION_LIMITS: DurableObjectNamespace<ActionLimits>;
  RESEARCH_JOBS: DurableObjectNamespace<ResearchJob>;
  MIXPANEL_PROJECT_TOKEN?: string;
  APP_ORIGIN?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_TRANSLATE_API_KEY?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM_EMAIL?: string;
  PUBLICATION_MODEL?: string;
  OPENROUTER_API_KEY?: string;
  IMMIGRATIONOK_API_KEY?: string;
  IMMIGRATIONOK_DESTINATIONS?: string;
  SHERPA_API_KEY?: string;
  OPAIGE_WEBHOOK_SECRET?: string;
  OPAIGE_API_KEY?: string;
  BACHS_SERVICE_CHECKOUT_VERIFIED?: string;
  BACHS_MODE?: string;
  BACHS_API_KEY?: string;
  BACHS_WEBHOOK_SECRET?: string;
  BACHS_RECURRING_CURRENCIES?: string;
}
