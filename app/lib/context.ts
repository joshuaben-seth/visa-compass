import { type guestIdentity } from '@/routes/api/billing/helpers/access.ts';
import { type Env } from '@workers/env.ts';
import { createContext } from 'react-router';

export const cloudflareContext = createContext<{
  env: Env;
  ctx: ExecutionContext;
  country?: string;
}>();

export const visitorContext = createContext<ReturnType<typeof guestIdentity>>();

export const nonceContext = createContext<string>();

declare global {
  interface CloudflareEnvironment extends Env {}
}
