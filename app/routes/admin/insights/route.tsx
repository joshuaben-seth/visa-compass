import { countryName } from '@/components/countries.ts';
import { PageHead, Panel } from '@/components/ui.tsx';
import { getQuizInsights } from '@/routes/api/quiz/functions/index.ts';
import { memberResource } from '@/routes/api/shared/resource.ts';
import { quizSteps } from '@/routes/quiz/options.tsx';
import { type LoaderFunctionArgs, useLoaderData } from 'react-router';

export async function loader(args: LoaderFunctionArgs) {
  return memberResource(args, '/api/admin/welcome-quiz', getQuizInsights);
}

export default function Insights() {
  const result = useLoaderData<typeof loader>();
  return (
    <>
      <PageHead title="Quiz insights" />
      {!result?.total ? (
        <p>No completed quizzes yet.</p>
      ) : (
        <>
          <p>
            {result.total} completed {result.total === 1 ? 'quiz' : 'quizzes'}. Each
            browser contributes its most recent submission.
          </p>
          <div className="fields">
            {quizSteps.map((step, index) => (
              <Panel key={step.key}>
                <h3>{step.label}</h3>
                <ul className="files">
                  {result.totals[index].map((row) => (
                    <li key={row.value} className="row between">
                      <span>
                        {step.options?.find(([key]) => key === row.value)?.[1] ??
                          (
                            {
                              skipped: 'Skipped',
                              unsure: 'Open to suggestions',
                            } as Record<string, string>
                          )[row.value] ??
                          (step.key === 'countries'
                            ? countryName(row.value)
                            : row.value)}
                      </span>
                      <strong>{row.n}</strong>
                    </li>
                  ))}
                </ul>
              </Panel>
            ))}
          </div>
        </>
      )}
    </>
  );
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';
