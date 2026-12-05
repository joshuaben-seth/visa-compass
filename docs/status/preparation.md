# Project setup

The workspace started empty. A single Cloudflare Worker now serves the PWA, API, and backoffice. The Cloudflare account contains the `visa-compass` D1 database and the private `visa-compass-documents` R2 bucket. The Durable Object classes and both cron triggers are deployed with the Worker.

The public app served successfully at the workers.dev address. The local Miniflare integration test exercised the Worker with separate D1, R2, and Durable Object storage.

The production Worker still needs Google OAuth credentials, an OpenRouter API key, and Resend credentials. The first administrator signs up directly from the backoffice.
