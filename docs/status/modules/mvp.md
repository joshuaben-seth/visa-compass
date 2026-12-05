# Applications and subscription rollout

The local app implements destination and purpose browsing, two guest detail views, three free account detail views per rolling 24 hours, one free application, and private documents under 1 MB. The backoffice publishes regional prices and the billing system receives signed Bachs events. Applicant and staff screens use Google and email codes. The recovery endpoint is limited to previously enrolled accounts without an email.

The Worker integration test runs against isolated D1, R2 and Durable Object storage, with simulated Google, Resend and Bachs responses. It covers account linking and recovery, invitations, pathway access across concurrent requests, document ownership and size limits, application updates, pricing, checkout, signed events and downgrade behavior.

A Chrome walkthrough at mobile and desktop widths exercised both discovery choices, signup on a third pathway, email verification, resuming preparation, the Applications page, publishing and previewing a price, and the fourth-pathway offer.

Deployment, actual email delivery, live Google consent and a provider-backed Bachs sandbox checkout still need verification on the target environment. The README includes setup and a sandbox acceptance walkthrough.
