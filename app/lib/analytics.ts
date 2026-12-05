import { type Session } from '@shared/types.ts';

let previousView = '';

let previousStep = 0;

let device: string;

let owner: string;

const identityKey = 'vc-analytics-identity';

function identity(user: string) {
  try {
    const saved = JSON.parse(localStorage.getItem(identityKey) || 'null');
    if (saved && typeof saved.device === 'string') ({ device, owner } = saved);
  } catch {
    /* Storage can be unavailable. */
  }
  if (!device || (owner && owner !== user)) device = crypto.randomUUID();
  owner = user;
  try {
    localStorage.setItem(identityKey, JSON.stringify({ device, owner }));
  } catch {
    /* Use in-memory identity. */
  }
  return { $device_id: device, ...(user && { $user_id: user }) };
}

function track(
  session: Session,
  event: string,
  properties: Record<string, string | number>,
) {
  if (!session.mixpanelToken) return;
  const payload = {
    event,
    properties: {
      ...properties,
      ...identity(session.user?.id ?? ''),
      token: session.mixpanelToken,
      time: Date.now(),
      $insert_id: crypto.randomUUID(),
    },
  };
  void fetch('https://api-eu.mixpanel.com/track?ip=0', {
    method: 'POST',
    body: JSON.stringify([payload]),
    headers: { 'Content-Type': 'application/json' },
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    keepalive: true,
  }).catch(() => {});
}

export function quizStep(session: Session, step: number) {
  if (step === previousStep) return;
  previousStep = step;
  track(session, 'Quiz Step Viewed', { screen: 'quiz', step });
}

export function screenView(
  session: Session,
  screen: string,
  context = '',
  trigger = '',
  outcome = '',
) {
  const key = JSON.stringify([screen, context, trigger, session.user?.id]);
  if (key === previousView && !outcome) return;
  previousView = key;
  previousStep = 0;
  if (!screen) return;
  track(session, 'Screen Viewed', {
    screen,
    ...(outcome && { quiz_outcome: outcome }),
  });
  if (screen === 'pathway')
    track(session, 'Pathway Viewed', { screen, pathway_id: context });
  if (trigger)
    track(session, 'Access Prompt Shown', {
      screen,
      prompt_type: screen === 'upgrade' ? 'upgrade' : 'signup',
      trigger,
    });
}
