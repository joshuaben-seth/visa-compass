# Visa providers and paid application services

## Where to find it

In **Backoffice > Visa providers**, activate a provider, refresh a catalogue, link a source record to a pathway, set Opaige service defaults, and configure individual route offers. In **Backoffice > Application support**, set the price of a staff review. A blank staff price closes new staff review sales. All three external providers start disabled.

Applicants browse the existing Explore directory. Their profile compares saved passports and optional answers with locally stored conditions. An application holds its checklist snapshot. Its **Application services** section shows the paid options available for that route, asks for consent and presents an itemised quote before opening Bachs. Returning to an application shows its payment, review or filing status.

## Supplier setup

Use each company's sandbox credentials on a separate database from production. Supply credentials as Worker secrets. Local development reads the names in `.env.example`.

| Integration | Configuration and activation |
| --- | --- |
| ImmigrationOK | Keep ImmigrationOK disabled for the initial rollout while VisaCompass discusses API access and catalogue licensing with the provider. Once access is granted, set `IMMIGRATIONOK_API_KEY`. The importer reads `/meta`, destination pathways and each route's checklist. If the contracted metadata lacks a destination list, set `IMMIGRATIONOK_DESTINATIONS` to the permitted comma-separated ISO country codes. Verify the authenticated response shape, rights to display and store it, and the permitted data lifetime before enabling it. [ImmigrationOK API](https://immigrationok.com/developers) |
| Sherpa | Keep Sherpa disabled for the initial rollout while VisaCompass arranges API access. Once access is granted, set `SHERPA_API_KEY`, confirm the permitted data lifetime and activate the feed in the backoffice. Active visitor products supply eligible passport nationalities, stay details and published retail estimates when available. [Sherpa Products API](https://docs.joinsherpa.io/products-v2/quickstart.html) |
| Opaige | Set `OPAIGE_API_KEY` and `OPAIGE_WEBHOOK_SECRET`. Register `/api/webhooks/opaige`. Confirm approved review routes, intake scopes, government fee wallet, and retention of results with the company account. Enter the contracted service cost, reference and expiry for each enabled offer. For filing, choose the provider's route code and record the official fee and currency. [Opaige API](https://opaige.com/developers) |
| Bachs | Use the existing mode, matching API key and webhook secret. Subscribe `/api/webhooks/bachs` to `collection.succeeded`, `checkout.expired`, `refund.paid` and `refund.failed` alongside the existing subscription events. Verify the currency and merchant fee settings so the amount charged matches the applicant's quote. [Bachs Checkout](https://docs.bachs.io/guides/checkout/checkout-sessions) · [Collection events](https://docs.bachs.io/guides/webhooks/events/collection-succeeded) |

**Production checkout gate.** Keep `BACHS_SERVICE_CHECKOUT_VERIFIED=false` until the merchant can demonstrate that an already opened hosted link cannot initiate payment at an outdated price after a supplier fee changes. The application rejects reopening a superseded quote and refunds a payment settled against it. Bachs documents session expiry. Its public reference does not establish merchant-side revocation of an issued link. A configuration flag records successful verification. It does not revoke hosted links. Leave live one-time sales off if the merchant cannot provide this guarantee.

## Daily operations

The existing daily Worker trigger starts catalogue imports at 03:17 UTC. The five-minute trigger continues staged imports, checks active filings, processes signed Bachs events and sends pending refunds. A partial or failed refresh leaves the last completed catalogue available until its individual records expire. Turning off an integration stops new sales that depend on it. A saved application retains its snapshot. Staff can map ambiguous records under **Review imported records** and then refresh the catalogue. Existing case reconciliation continues after deactivation.

A percentage markup applies to the contracted service cost. For example, a service costing USD 10, a government fee of USD 100 and a 20% markup produce a total of USD 112. Flat defaults have a currency. A flat override in the offer's currency supports another market. Clearing an override restores the service default. Staff may update an offer's supplier price and validity when the contract changes. Existing staff review requests retain their recorded terms. A request awaiting payment under the former process stays visible to the team and blocks a second purchase while the team resolves it.

Eligibility uses the data actually available for a route. The evaluator supports explicit comparisons, source dates, exceptions and unknown facts. Profile changes never trigger a supplier eligibility request. Fees with a supported party basis are calculated locally. A missing mandatory charge appears as unconfirmed. Proof of funds stays outside the payable estimate.

Opaige reviews use the applicant's selected PDF, JPEG and PNG files. VisaCompass assembles a private PDF, maps evidence to the original filenames and page numbers, and deletes the assembled copy after a completed review. Expired or cancelled review copies are eligible for cleanup after seven days. Excerpted review results are private and are cleared when the application is deleted. The provider's own retention period is a separate contract term.

For filings, the applicant completes the hosted intake and required declaration. VisaCompass checks route-specific wallet support, currency, funds and the official fee before charging. The provider's conversion hold is recorded separately. If a supported government fee increases, VisaCompass requests a new acceptance for the difference. An excess official fee creates a Bachs refund. A missing currency breakdown or receipt goes to reconciliation. Routes requiring direct government payment continue to show their official guidance and do not qualify for this paid filing flow. If the intake response is lost, staff can recover the existing intake by its matching provider reference. After an ambiguous final submission the worker checks the existing government case.

## Verification and rollout

Run `pnpm run check` and `pnpm test`. The integration tests use isolated D1 and R2 storage, fictional applicants and simulated supplier responses. They cover catalogue identity and expiry, local matching and fee estimates, staff pricing permissions, markup overrides, repricing, signed payment events, late and duplicate collections, refunds, PDF evidence, signature and wallet handling, and an uncertain submission. The provider settings, profile matches and applicant checkout screens were also exercised in Chrome at narrow and desktop widths, including dialog focus.

A Bachs sandbox call created a one-time USD 3.00 checkout with a one-minute lifetime. Retrieving the session returned the quoted amount, currency and a hosted checkout link. A retrieval about two seconds after its expiry timestamp still returned `open` and `requires_payment_method`. The read establishes what the API reported at that moment. No applicant information or payment was submitted, and the ability to initiate payment from that link remains unverified.

Before enabling a production provider, compare a representative authenticated response with its adapter fixtures. Test a duplicated programme, a nationality-specific offer and a missing mandatory fee. For Opaige, run a fictional paid review and a filing through the scoped company sandbox, including a declaration and the final fee receipt. The public Opaige test key returned a `visas:submit` scope error for the wallet check. Production keys, licensed catalogue coverage and provider-side fulfilment remain merchant acceptance steps.

The screens follow GOV.UK guidance for reviewing information before payment and W3C guidance for keyboard focus and reflow. [Check answers](https://design-system.service.gov.uk/patterns/check-answers/) · [Modal dialogs](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) · [Reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html)

