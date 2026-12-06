import { Skeleton } from '@/components/skeleton.tsx';
import { PageHead } from '@/components/ui.tsx';
import { getBillingStatus } from '@/routes/api/billing/functions/index.ts';
import { memberResource } from '@/routes/api/shared/resource.ts';
import { useEffect } from 'react';
import {
  Link,
  useLoaderData,
  useNavigate,
  useRevalidator,
  type LoaderFunctionArgs,
} from 'react-router';

export async function loader(args: LoaderFunctionArgs) {
  return memberResource(
    args,
    '/api/billing/status?order=' + args.params.orderId,
    getBillingStatus,
  );
}

export default function BillingReturn() {
  const result = useLoaderData<typeof loader>();
  const revalidator = useRevalidator();
  const navigate = useNavigate();
  useEffect(() => {
    if ((result?.order?.paid_until ?? 0) > Date.now()) {
      if (result?.order?.intent)
        sessionStorage.setItem('vc-return', result.order.intent);
      void navigate('/resume', { replace: true });
      return;
    }
    const timer = setInterval(() => {
      if (revalidator.state === 'idle') void revalidator.revalidate();
    }, 3000);
    return () => clearInterval(timer);
  }, [result, revalidator, navigate]);
  return (
    <>
      <PageHead
        title="Confirming payment"
        description="Your application will open when Bachs confirms the payment."
      />
      <Skeleton label="Waiting for payment confirmation" variant="lines" count={2} />
      <Link className="button" to="/plans">
        Open applications
      </Link>
    </>
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';
