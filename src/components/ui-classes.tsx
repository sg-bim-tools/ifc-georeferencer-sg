/**
 * Shared class strings for the design system. A .tsx file so the
 * class-string unit tests scan it too.
 * Accent = the `accent` token (teal) defined in src/index.css.
 */

/** Small uppercase heading inside a card, popover, list or guide. */
export const SECTION_LABEL =
  "text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400";

/** Label above a form field. */
export const FIELD_LABEL =
  "text-xs font-medium text-slate-700 dark:text-slate-300";

/** Every text link (and link-styled button): accent text, always
 *  underlined (teal vs grey body text is < 3:1, so colour alone is not
 *  enough — WCAG 1.4.1), accent focus ring. */
export const LINK =
  "cursor-pointer rounded-md text-accent-700 dark:text-accent-400 underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-accent-600 dark:focus-visible:ring-accent-400 data-focus-visible:ring-2 data-focus-visible:ring-accent-600 dark:data-focus-visible:ring-accent-400";

/** The "?" help buttons (header user guide + one per card): same colours,
 *  hover and focus; the caller adds layout and size. */
export const HELP_BUTTON =
  "cursor-pointer items-center justify-center rounded-md text-slate-500 dark:text-slate-400 outline-none transition-colors duration-150 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 data-focus-visible:ring-2 data-focus-visible:ring-accent-600 dark:data-focus-visible:ring-accent-400";
