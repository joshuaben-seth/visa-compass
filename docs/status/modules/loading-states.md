# Shared loading states

## Intent and acceptance

Every pending request should identify the content it owns. Keep navigation, stable headings, filter controls, open dialogs and unrelated sections visible. Use square placeholders and the existing visual tokens. Never add a loading delay or show a skeleton for a local filter or tab whose data is already available.

## Implementation

`app/components/skeleton.tsx` owns accessible placeholders for lines, fields, lists, cards, compact application cards, table rows, statistics, charts, profiles and document/image previews. Skeleton status labels are announced; decorative blocks are hidden from assistive technology. The stylesheet respects reduced-motion preferences.

`LoadingOutlet` in `app/components/route-loading.tsx` supplies destination-specific page content during framework navigation. The root shell stays mounted. Backoffice transitions preserve its section navigation as well. The previous route remains mounted but hidden until navigation completes or is cancelled, preserving local inputs. URL dispatch remains in `app/routes.ts`; loading layouts only describe presentation. Initial server-rendered content that already has its data is shown directly.

`LoadingRegion` and `useRegionPending` in `app/components/loading-region.tsx` match only their owning request paths, methods, JSON actions and record fields. They cover table filtering and pagination, provider settings, team and invitation lists, document lists, monthly prices and previews, profile updates, matches, application notes, individual checklist notes and document attachments, checklist refreshes and progress. Existing headings and filter controls remain available. Tables keep their column headings and current row count while fetching. Local directory filters remain instant.

Shared JSON forms and framework forms show submission progress while retaining their inputs. Only the submitted framework form becomes busy. Checkout preparation, research/model preference work, payment confirmation and workspace resumption also use local feedback. Research polling keeps existing results visible instead of replacing them every three seconds.

`LoadingImage` and `PdfPreview` use the shared skeleton inside the media area. Titles and download controls remain visible. Image load errors and PDF errors/password prompts stop the loader. Cached images resolve their state after mounting. Square thumbnails and pathway illustrations retain their existing sizes, cropping and responsive visibility.

## Verification

TypeScript and architecture checks pass. The full build and 28 tests pass, including five loading-specific tests for navigation scope, table filtering, request failure cleanup, operation/record matching and accessible status output. The loading tests were rerun after the final presentation adjustments.

Browser checks used an isolated local database, fictional files and delayed responses. Verified table-only loading with filters intact, backoffice navigation, provider-local saving feedback, application-list and detail navigation, note-only saves with the checklist visible, PDF skeleton-to-preview completion, Escape dismissal and focus return. Checked desktop and 390 px mobile layouts, with no horizontal overflow. A visual pass caught and fixed image overflow in cards; loaded images finish above their titles. Card skeletons follow the desktop grid and omit imagery at mobile sizes, matching the real cards.

Deployed to https://visacompass.app on 5 December 2026 as Worker version `29c79646-2b2d-4555-9296-abf4c8a0986d`. The production health endpoint returned HTTP 200 with `ok: true`. Home, quiz and provider pages returned HTTP 200. The deployed stylesheet, service worker, route-loading, loading-region and shared UI bundles matched the local build byte for byte. No database migrations or deployment configuration changes were needed.
