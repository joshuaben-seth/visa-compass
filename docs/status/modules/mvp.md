# Applications and subscription rollout

The local app implements destination and purpose browsing, unlimited guest and member pathway views, one free application, and private documents under 1 MB. The backoffice publishes regional prices and the billing system receives signed Bachs events. Applicant and staff screens use Google and email codes. The recovery endpoint is limited to previously enrolled accounts without an email.

The Worker integration test runs against isolated D1, R2 and Durable Object storage, with simulated Google, Resend and Bachs responses. It covers account linking and recovery, invitations, pathway access across concurrent requests, document ownership and size limits, application updates, pricing, checkout, signed events and downgrade behavior.

A desktop and mobile Chromium walkthrough covered five guest pathway views, a sample report, application creation and offer price validation.

Deployment, actual email delivery, live Google consent and a provider-backed Bachs sandbox checkout still need verification on the target environment. The README includes setup and a sandbox acceptance walkthrough.
