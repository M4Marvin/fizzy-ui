/**
 * Single source of truth for card/column colors.
 *
 * Values are Catppuccin CSS variables (imported in index.css) so index.css can
 * map them to high-contrast light and dark tokens; the fallbacks are the light
 * values, each keeping the dark crust/ink text above 4.5:1. All palette colors
 * back cards labelled with crust ink, so light and dark must both stay AA.
 */
export const PALETTE = [
  "var(--color-ctp-blue, #93c5fd)",
  "var(--color-ctp-green, #86efac)",
  "var(--color-ctp-yellow, #fde68a)",
  "var(--color-ctp-mauve, #d8b4fe)",
  "var(--color-ctp-pink, #f9a8d4)",
  "var(--color-ctp-teal, #5eead4)",
  "var(--color-ctp-peach, #fdba74)",
  "var(--color-ctp-sky, #7dd3fc)",
];

/** Semantic zone colors (muted; crust ink passes WCAG AA in both themes). */
export const DONE_COLOR = "var(--color-ctp-overlay1, #a6adc8)";
export const NOTNOW_COLOR = "var(--color-ctp-overlay2, #9399b2)";
export const MAYBE_COLOR = "var(--color-ctp-blue, #93c5fd)";

/** Golden-ticket styling, shared by board cards, the golden view and dialogs. */
export const GOLD_GRADIENT =
  "linear-gradient(135deg, var(--color-ctp-yellow, #fde68a), var(--color-ctp-peach, #fdba74) 60%, var(--color-ctp-pink, #f9a8d4))";
export const GOLD_INK = "var(--color-ctp-crust, #11111b)";

/** Readable name for a palette value, e.g. "var(--color-ctp-blue)" -> "blue". */
export function colorName(color: string): string {
  return color.match(/--color-ctp-([a-z0-9]+)/)?.[1] ?? color;
}
