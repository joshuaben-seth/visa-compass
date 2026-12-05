import { InfoPage } from '@/routes/legal/content.tsx';

export default function Page() {
  return <InfoPage page="terms" />;
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';
