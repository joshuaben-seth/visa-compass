import { type Session } from '@shared/types.ts';
import { useRouteLoaderData } from 'react-router';

export function useSession() {
  return (useRouteLoaderData('root') as { session: Session }).session;
}
