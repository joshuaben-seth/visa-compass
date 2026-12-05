# User interface components

Use VisaCompass components for every user-facing control across the public app and the backoffice, including dialogs. Start with `app/components/ui.tsx` and `app/components/countries.ts`. Use the shared select for fixed choices and the searchable country picker for destination selection.

When a control needs new behavior, extend the existing component or add a reusable component to the shared UI. Keep native form elements inside the component where needed for accessibility, keyboard interaction, and form submission. Every visible control should use the project’s styling and interaction patterns.

## Project-wide visual design

Apply these rules to every public and backoffice screen, at every viewport size and in loading, empty, focus, and error states. Use straight edges throughout. Avoid pills, circular frames, curved panels, and rounded image masks.

Use the shared `.shell` width and responsive gutters for every public and backoffice page. Align the outer edges of each page with the shell, including on detail, edit, sign-in, and loading screens. Keep page width consistent when navigating between routes or tabs. Apply component-specific sizing only within the page.

Treat the tokens in `public/styles.css` as the source of truth. Use paper and sheet for backgrounds, ink and muted for text, wine for primary actions, brick for focus and accents, and rule and edge for borders. Use the semantic tokens for errors, warnings, and success. Keep Montagu Slab for display text and Instrument Sans for controls and body copy. Reuse existing spacing, panels, fields, and button styles.

Use square corners for interface surfaces and controls, including profile photos, tags, dialogs, and loading placeholders.

Use the shared country picker in `app/components/countries.ts` for country inputs. Show flags alongside country names, and keep multi-select options selectable across the whole row.

# React Router project structure

Use React Router Framework Mode with its standard root, entry files, Vite integration, and typed route configuration. Keep `app/routes.ts` as the explicit URL map using React Router's `route`, `index`, and `prefix` helpers. Do not introduce custom route discovery or a manual browser router.

Group related functionality in nested directories under `app/routes/`. Each page or resource route lives in its own directory with a `route.tsx` module. Put API endpoints and their route configuration under `app/routes/api/`. Each API module has a `controller.ts` and a `functions/` directory containing one named function per endpoint operation. Put shared module logic and payload schemas in a colocated `helpers/` directory. API modules use `.ts`; do not create per-endpoint route directories for them. Keep page components, loaders, actions, and route-specific server code together under the owning route. Do not add a separate `modules` directory or flatten related routes into long dotted filenames.

Use TSX for page route and UI modules, including colocated page server code. API controllers and functions use TypeScript. Reserve TypeScript files for framework configuration, shared data contracts, database definitions, and platform types. Keep all database models in `app/db`.

# Code readability and cleanup

Write code vertically with descriptive names, one statement per line, and separate variable declarations. Use the repository's Prettier configuration. Avoid compressed functions, multiple statements on one line, and long horizontal JSX or object definitions.

When replacing or reorganizing code, remove superseded files, dead imports, unused helpers, and unused dependencies after checking their references. Preserve historical migrations, required deployment compatibility classes, and local user data.

# Import shortcuts

Use `@/` for application imports, `@db/` for database files, `@shared/` for shared data and types, `@workers/` for platform code, and `@config` for deployment settings. Keep sibling imports relative when that is clearer. Avoid chains of parent-directory imports. Framework configuration may use direct sibling imports because it loads before application aliases.

Each API module exports its endpoint functions through `functions/index.ts`. Name endpoint files with clear action phrases in dash-case, such as `list-administrators.ts`, and match the exported function name in camelCase, such as `listAdministrators`. Each HTTP method maps to its own operation. Keep its orchestration and endpoint logic in that file, and share reusable business operations through the owning module’s `helpers/` directory. Controllers import from that barrel and declare their route/method maps. Use the single shared `controller()` in `app/routes/api/shared/controller.ts` for matching, dispatch, and HTTP response/error handling. Do not duplicate selection or dispatch functions across controllers. Use dash-case for source filenames. Use camelCase for functions and variables, and PascalCase for React components and classes. Preserve external API fields and database column names when their contracts require a different casing.

# API validation and database access

Use `endpoint()` from `app/routes/api/shared/request.ts` for authentication, authorization, origin checks, policy acceptance and staff auditing. Controllers declare route/method maps and call the shared controller. Do not select methods or dispatch URL paths again inside endpoint functions.

Parse request bodies with `payload()` and a Zod schema. Keep reusable schemas and field validators shared. Use typed provider contracts and model-derived record types. Keep `noImplicitAny`, `strictNullChecks`, `noUnusedLocals`, and `noUnusedParameters` enabled. Do not add explicit `any`, type-check suppressions or raw D1 queries to API code.

Use Drizzle query builders and the entities in `app/db` for all application database access, including Durable Object storage. Use `sql` only for database expressions such as SQLite JSON functions, conditional values and aggregates. Build subqueries with Drizzle. Keep atomic changes in Drizzle batches or transactions. Generate and check D1, research-storage and quota-storage migrations with `pnpm db:generate` and `pnpm db:check`. Preserve historical migrations and existing data.

Preserve the production UI's markup structure and CSS classes when moving a screen or component to React. Keep dialogs, tabs, side panels, document previews, image fields, quiz choices, and directory filters in shared React components. Compare desktop and mobile states in the browser after changes, including completing forms and handling validation errors.

Use React Router's normalized `args.url` in API controllers and endpoint middleware. The raw `request.url` includes framework transport details such as `.data`. Exercise fetcher submissions in addition to direct HTTP requests when checking API routes.
