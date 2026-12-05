import { InfoPage } from '@/routes/legal/content.tsx';

export default function Page() {
  return <InfoPage page="about" />;
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';
