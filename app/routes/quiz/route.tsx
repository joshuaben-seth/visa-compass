import { PendingForm as Form } from '@/components/ui.tsx';
import { CountryPicker } from '@/components/countries.ts';
import { Button, ErrorMessage, Field, RadioChoice } from '@/components/ui.tsx';
import { listPathways } from '@/routes/api/pathways/functions/index.ts';
import { saveWelcomeQuiz } from '@/routes/api/quiz/functions/index.ts';
import { apiRequest, resource } from '@/routes/api/shared/resource.ts';
import { useEffect, useRef, useState } from 'react';
import {
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from 'react-router';
import { quizSteps } from './options.tsx';

export async function loader(args: LoaderFunctionArgs) {
  return { pathways: await resource(args, '/api/pathways', listPathways) };
}

export async function action(args: ActionFunctionArgs) {
  const fields = await args.request.formData();
  const params = new URLSearchParams();
  const headers = new Headers();
  headers.append(
    'Set-Cookie',
    'vc-welcome-quiz=1; Path=/; SameSite=Lax; Max-Age=31536000',
  );
  if (fields.get('intent') !== 'skip') {
    const answers = {
      purpose: fields.get('purpose') || null,
      countries: fields.getAll('countries'),
      timing: fields.get('timing') || null,
      budget:
        fields.get('intent') === 'skip-question' ? null : fields.get('budget') || null,
    };
    const response = await apiRequest(
      args,
      '/api/welcome-quiz',
      saveWelcomeQuiz,
      'POST',
      answers,
    );
    if (!response.ok) return await response.json();
    for (const cookie of response.headers.getSetCookie())
      headers.append('Set-Cookie', cookie);
    if (fields.get('intent') === 'preferences')
      return redirect('/profile/preferences?saved=1', { headers });
    if (answers.purpose && answers.purpose !== 'unsure')
      params.set('purpose', String(answers.purpose));
    for (const code of answers.countries)
      if (code !== 'unsure') params.append('country', String(code));
  }
  return redirect('/explore' + (params.size ? '?' + params : ''), {
    headers,
  });
}

export function Quiz({
  pathways,
}: {
  pathways: import('@shared/types.ts').PathwayCard[];
}) {
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<{
    purpose?: string | null;
    countries: string[];
    timing?: string | null;
    budget?: string | null;
  }>({ countries: [] });
  const heading = useRef<HTMLHeadingElement>(null);
  const navigation = useNavigation();
  const result = useActionData() as { error?: string } | undefined;
  const current = quizSteps[step];
  const selected = answers[current.key as keyof typeof answers];
  const hasAnswer = Array.isArray(selected) ? selected.length > 0 : Boolean(selected);
  const busy = navigation.state !== 'idle';
  useEffect(() => {
    if (step > 0) heading.current?.focus({ preventScroll: true });
  }, [step]);
  const skip = () => {
    setAnswers({ ...answers, [current.key]: current.key === 'countries' ? [] : null });
    setStep(step + 1);
  };
  return (
    <section className="welcome-quiz" aria-labelledby="quiz-question">
      <Form method="post" action="/quiz" aria-busy={busy}>
        <div className="quiz-meta">
          <span>
            Question {step + 1} of {quizSteps.length}
          </span>
          <Button
            type="submit"
            name="intent"
            value="skip"
            className="text-action"
            disabled={busy}
          >
            Skip quiz
          </Button>
        </div>
        <progress
          value={step + 1}
          max={quizSteps.length}
          aria-label={'Question ' + (step + 1) + ' of ' + quizSteps.length}
        />
        <h1 id="quiz-question" ref={heading} tabIndex={-1}>
          {current.title}
        </h1>
        {current.hint && <p className="muted">{current.hint}</p>}
        {Object.entries(answers).flatMap(([key, value]) =>
          (Array.isArray(value) ? value : value ? [value] : []).map((part, i) => (
            <input key={key + i} type="hidden" name={key} value={part} />
          )),
        )}
        <div
          className={current.options ? 'quiz-choices' : 'quiz-destinations'}
          role="group"
          aria-labelledby="quiz-question"
        >
          {current.key === 'countries' ? (
            <Field label="Destinations">
              <CountryPicker
                name="selection"
                codes={[...new Set(pathways.map((p) => p.country_code))]}
                leadingOptions={[['unsure', 'I’m open to suggestions']]}
                value={answers.countries}
                multiple
                onChange={(countries: string[]) => {
                  const added = countries.find(
                    (code) => !answers.countries.includes(code),
                  );
                  setAnswers({
                    ...answers,
                    countries:
                      added === 'unsure'
                        ? ['unsure']
                        : countries.filter((code) => code !== 'unsure'),
                  });
                }}
                placeholder="Choose destinations"
              />
            </Field>
          ) : (
            current.options?.map(([id, label]) => (
              <RadioChoice
                key={id}
                name="current-answer"
                label={label}
                value={id}
                checked={selected === id}
                onChange={() => setAnswers({ ...answers, [current.key]: id })}
              />
            ))
          )}
        </div>
        <div className="quiz-actions">
          {step > 0 && (
            <Button
              className="text-action"
              onClick={() => setStep(step - 1)}
              disabled={busy}
            >
              Back
            </Button>
          )}
          {step < quizSteps.length - 1 ? (
            <>
              <Button
                className="text-action"
                onClick={(event) => {
                  event.preventDefault();
                  skip();
                }}
              >
                Skip question
              </Button>
              <Button
                onClick={(event) => {
                  event.preventDefault();
                  setStep(step + 1);
                }}
                disabled={!hasAnswer}
              >
                Continue
              </Button>
            </>
          ) : (
            <>
              <Button
                className="text-action"
                type="submit"
                name="intent"
                value="skip-question"
                disabled={busy}
              >
                Skip question
              </Button>
              <Button type="submit" disabled={!hasAnswer || busy}>
                Show pathways
              </Button>
            </>
          )}
        </div>
        <ErrorMessage message={result?.error} />
        {step === 0 && (
          <p className="quiz-note">
            Your goal and destinations guide your results. Your answers also help us
            decide what guidance to add.
          </p>
        )}
      </Form>
    </section>
  );
}

export default function QuizPage() {
  return <Quiz pathways={useLoaderData<typeof loader>().pathways} />;
}

export { PageError as ErrorBoundary } from '@/components/page-error.tsx';

export const handle = { screen: 'quiz', private: false };
