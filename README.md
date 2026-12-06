# VisaCompass

VisaCompass helps people explore immigration pathways by destination or purpose and prepare an application using a private checklist and documents.

## Run and test locally

The app uses React Router Framework Mode. Pages live in nested directories under `app/routes`, with `route.tsx` files for loaders, actions and views. API modules live in `app/routes/api/<module>`, each with a `controller.ts` route map and named exports from `functions/index.ts`. Each endpoint operation has an action-named file, for example `team/functions/list-administrators.ts` exports `listAdministrators`. Reusable business logic and schemas live in the module’s `helpers` directory. One shared `controller()` matches paths and methods, invokes handlers and returns HTTP responses for both results and errors. Shared middleware handles authentication, permissions, origin checks, policy acceptance and auditing. Request payloads use Zod schemas, and API responses carry their result types into page loaders.

Shared React controls live in `app/components`. Database models and the Drizzle clients live in `app/db`. All application database operations use Drizzle, including private Durable Object storage. SQLite JSON functions, aggregates and conditional values are expressed within model queries. Application imports use `@/`, with `@db/`, `@shared/` and `@workers/` for the other source directories.

Run `pnpm db:generate` after changing a database model and review the generated migration. `pnpm db:check` validates all three migration histories: D1, research storage and request quotas. Private storage migrations run when their Durable Objects initialize and preserve existing rows. Existing SQL migrations remain in order. The generated baseline records their schema and is skipped when applying migrations to an existing database.

Use Node.js 22 or later and pnpm 10.17.0. Install dependencies with `pnpm install --frozen-lockfile`, then run `pnpm run check` and `pnpm test`. The checks enforce typed parameters, strict null handling, unused variables and imports, and the API module conventions. The integration suite uses isolated Cloudflare storage and simulated payment, email, and Google responses.

For a local walkthrough, run the following command and open the loopback address printed in the terminal. If another server is running there, choose a different port with `PORT`.

```sh
pnpm dev
```

First-time visitors can answer four optional questions about purpose, destinations, timing and preparation budget. Finishing applies purpose and destination to Explore. Skip quiz opens the directory immediately. Open Profile, then Edit preferences to revisit the answers and explore matching pathways. Staff can see aggregate answers in Backoffice under Quiz insights.

On Explore, open Destination to search and select countries by name and flag. Choose a Purpose to narrow the matches. Clear filters resets the directory. Open two different pathways, then click a third to see signup. Sign in with Google or enter the six-digit code delivered to your email. The free account starts with three pathway views in a rolling 24 hours and one application. Open `/backoffice` and sign in with an authorized email. Under Team, the owner can add an email directly, create an invitation, or remove an administrator. The backend checks the current grant on each staff request. Staff who used the old preview must sign in again, and the owner must grant access to any returning delegates. In Billing, publish a default price using country `*` and currency `USD`, then add or preview individual markets. Local data persists in `.wrangler/state`. Use the same browser origin for the whole walkthrough.

## Provider settings

For local provider testing, copy `.env.example` to an ignored `.env` and run `pnpm dev` (default port 8788). Only the local dev server loads this file. Set production provider settings on the Cloudflare Worker under Runtime variables and secrets. Use Text for the sender address and billing mode, and Secret for API keys and webhook signing secrets. Deployments preserve dashboard Text, JSON and Secret values. The deploy script explicitly sets `APP_ORIGIN` from `cloudflare.deploy.json`.

| Settings                                        | Use                                                                                                                                                               |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET          | Register the exact callback at `https://visacompass.app/api/auth/google/callback` for production.                                                                 |
| RESEND_API_KEY, RESEND_FROM_EMAIL               | Deliver sign-in codes and staff invitations from a verified sender.                                                                                               |
| BACHS_MODE, BACHS_API_KEY, BACHS_WEBHOOK_SECRET | Choose sandbox or live. Use a matching Bachs API key, the endpoint's signing secret, and a separate deployment and database for each environment.                 |
| BACHS_RECURRING_CURRENCIES                      | USD is enabled by default. Add a currency only after confirming recurring checkout support on the merchant account. Other markets use the published USD fallback. |

Existing passkey-only accounts have a recovery link on the sign-in screen. Staff with a legacy credential use their previous username prefixed with `staff:`. After proving ownership, link a verified email or Google account. New accounts use email or Google.

## Visa providers

Backoffice now includes **Visa providers** for ImmigrationOK and Sherpa catalogue feeds, Opaige reviews and filings, and route pricing. Applications use Bachs for one-time purchases. The setup guide lists the bindings, per-provider switches and merchant checks required before live activation. [Provider setup and operations](docs/status/modules/visa-providers.md)

## Bachs sandbox acceptance

1. Register the deployment's public HTTPS `/api/webhooks/bachs` endpoint in Bachs. For local testing, use Bachs' local forwarding tool with its signing secret. Subscribe to `checkout.completed`, `checkout.expired`, `invoice.paid`, `invoice.payment_failed`, and the three `customer.subscription.created`, `updated`, and `deleted` events.
2. Publish a monthly price in the backoffice. Open a fourth pathway on a free account. Check the displayed price and complete a hosted sandbox checkout.
3. Confirm the blocked pathway opens after the signed invoice is processed. Repeat with the browser closed after checkout. Replay the same event and verify that the paid-through date stays the same.
4. Open Account to manage the subscription. Verify renewal, failed renewal and cancellation. After the paid period expires, keep one application editable. Other saved checklists and documents remain accessible.

The Worker stores verified deliveries before acknowledgment. Pending events retry every five minutes on the deployed Worker. Billing access uses verified paid periods. Storage cleanup runs daily. Staff maintain source review dates manually.

## Deployment

`pnpm run deploy` builds the Worker, applies D1 migrations, deploys the React Router build with Wrangler and checks health. The deploy script reads `origin` from `cloudflare.deploy.json` and publishes it as the Worker’s `APP_ORIGIN` binding. Production uses `https://visacompass.app`. Cloudflare manages the custom domain mapping. Configure and verify sign-in, email delivery, Bachs sandbox checkout and webhook delivery on the intended environment before a live rollout.

## Backoffice research

Set `OPENROUTER_API_KEY` in the local .env or as a Worker secret. In Backoffice, open AI research, choose a destination and a model from your OpenRouter account, then select Research pathways. OpenRouter charges the account for model usage and web searches. The page searches official sources by purpose, follows additional catalogue results, and researches each candidate separately. Research runs in a Durable Object. Reopen the page to reconnect to an active job.

Expand a candidate to inspect the original evidence and model confidence, edit its pathway form, and enter the date you reviewed the source. Save it as a draft, explicitly select publication, or drop it. A confidence percentage is a model estimate. Check conditional rules and coverage against the destination authority’s current index. Unconfirmed details may be blank. Research jobs and candidates persist on the server until saved or discarded.

Visitors can choose Language in the site header. The default service is Apertium, a rule-based translator supporting Spanish, Catalan, Esperanto, Galician and Croatian from English. For wider language coverage, set GOOGLE_TRANSLATE_API_KEY in the local .env or as a Worker secret and enable Google Cloud Translation Basic on that key. The visitor language preference is stored on the device. The backoffice uses English.

## Mixpanel

Set `MIXPANEL_PROJECT_TOKEN` to the project token from Mixpanel Project Settings. Use a Cloudflare Worker Text variable in production or the ignored local `.env` for development. An empty value disables delivery. This integration uses the EU ingestion endpoint (`api-eu.mixpanel.com`) and Simplified ID Merge. Use a separate project token when testing.

Public screens send named events directly. Server milestones are saved with the business change and delivered by the five-minute Worker schedule. Account creation, application creation, the first checklist completion or file upload per application, and the first verified paid subscription per account and billing mode are counted once. Filter paid conversions to `billing_mode = live` for production reports.

For activation, build a seven-day funnel from Account Created through Application Started to First Preparation Step Completed. For signup and payment, start with Access Prompt Shown filtered by prompt_type (signup or upgrade) and end with Account Created or Paid Subscription Started. For quiz drop-off, use Quiz Step Viewed filtered by step 1 through 4, then Screen Viewed filtered to explore and quiz_outcome completed. Count skipped quizzes separately using quiz_outcome skipped. To estimate exits, use timeout-based sessions and exclude the four server milestone events from session calculations. In Flows, work backwards from Session End and break the preceding browser event down by its screen property. For a screen exit rate, divide sessions ending on that screen by sessions containing Screen Viewed for that screen. Browser events are best effort. A last screen indicates where observation stopped, including when someone returns later.
