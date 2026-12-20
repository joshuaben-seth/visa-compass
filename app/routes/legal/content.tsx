import { PageHead } from '@/components/ui.tsx';

export const content = {
  cookies: {
    title: 'Cookie notice',
    paragraphs: [
      'VisaCompass uses a visitor cookie to remember pathway access, acknowledgments and quiz preferences. Sign-in cookies keep you signed in and help verify your sign-in request.',
      'When analytics is enabled, your browser stores a random identifier so Mixpanel can connect visits with your account after sign-in.',
      'Your browser also remembers whether you finished or skipped the quiz. We record the version of each notice you accept and when you accept it.',
    ],
  },
  terms: {
    title: 'Terms and conditions',
    paragraphs: [
      'VisaCompass helps you research visa pathways and organise your own applications. Check current requirements, fees and deadlines with the official authority before applying. You are responsible for submitting your application.',
      'Upload only files you have permission to store. A tagged file can appear on matching steps in your own applications. Adding a file or checking a step does not submit it to an immigration authority.',
      'The free plan includes pathway views and application preparation up to the limits shown in the app. A subscription includes additional access. Optional document checks are priced separately per check. If you subscribe, the price shown at checkout renews monthly until you cancel. You can manage your subscription from your account.',
    ],
  },
  about: {
    title: 'About VisaCompass',
    paragraphs: [
      'VisaCompass helps people discover, understand, and prepare for visa and immigration pathways around the world.',
      'Browse the pathway directory and sign in to prepare applications. Where available, you can buy a document consistency check before you submit.',
      'VisaCompass is a self-service companion. It does not act as an immigration agency or guarantee approvals. Always confirm current requirements with the official source.',
    ],
  },
  privacy: {
    title: 'Privacy',
    paragraphs: [
      'VisaCompass stores your profile, applications, and checklist progress in Cloudflare. Your profile can include your name, photo, passport countries and recently viewed pathways. Passport copies go into your private Documents vault and can be reused on matching checklist steps. Files are stored privately. When you request a staff review, administrators can read the files you select and leave feedback. You can download or remove files from your account.',
      'We use Mixpanel to measure public screen visits, quiz steps, signup prompts, application progress and paid subscriptions. Events use a browser or account identifier. Quiz answers, document names and contents, notes and email addresses are excluded.',
      'The optional welcome quiz saves the answers you submit. Staff can see totals for each answer. Skipping the entire quiz discards that attempt.',
      'When you select a reading language, VisaCompass sends page text to its translation provider. Your notes, file contents and form entries are excluded. The browser remembers your language choice.',
      'VisaCompass uses verified email or Google for sign-in. A VisaCompass team member reviews the documents you choose. With your separate permission, they may send those files and trip details to Opaige, which retains its result. You receive feedback from our team. Bachs processes one-time and subscription payments. You can choose to save your card for purchases you approve and manage your saved payment methods in your account. Your country determines which published subscription price appears.',
    ],
  },
};

export function InfoPage({ page }: { page: keyof typeof content }) {
  const value = content[page];
  return (
    <div className="prose">
      <PageHead title={value.title} />
      {value.paragraphs.map((paragraph) => (
        <p key={paragraph}>{paragraph}</p>
      ))}
    </div>
  );
}
