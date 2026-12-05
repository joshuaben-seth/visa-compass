# User interface components

Use VisaCompass components for every user-facing control across the public app and the backoffice, including dialogs. Start with `public/ui.ts`, `public/pickers.ts`, and `public/modal.ts`. Use the shared select for fixed choices and the searchable country picker for destination selection.

When a control needs new behavior, extend the existing component or add a reusable component to the shared UI. Keep native form elements inside the component where needed for accessibility, keyboard interaction, and form submission. Every visible control should use the project’s styling and interaction patterns.

## Project-wide visual design

Apply these rules to every public and backoffice screen, at every viewport size and in loading, empty, focus, and error states. Use straight edges throughout. Avoid pills, circular frames, curved panels, and rounded image masks.

Use the shared `.shell` width and responsive gutters for every public and backoffice page. Align the outer edges of each page with the shell, including on detail, edit, sign-in, and loading screens. Keep page width consistent when navigating between routes or tabs. Apply component-specific sizing only within the page.

Treat the tokens in `public/styles.css` as the source of truth. Use paper and sheet for backgrounds, ink and muted for text, wine for primary actions, brick for focus and accents, and rule and edge for borders. Use the semantic tokens for errors, warnings, and success. Keep Montagu Slab for display text and Instrument Sans for controls and body copy. Reuse existing spacing, panels, fields, and button styles.

Use square corners for interface surfaces and controls, including profile photos, tags, dialogs, and loading placeholders.

Use the shared country picker in `public/countries.ts` for country inputs. Show flags alongside country names, and keep multi-select options selectable across the whole row.
