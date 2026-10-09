/**
 * Single source of truth for card/column colors.
 *
 * Values are Catppuccin Mocha CSS variables (imported in index.css) so they
 * stay themeable. All palette pastels have >= 8.9:1 contrast with crust ink;
 * the muted zone colors are picked to keep that same ink above 4.5:1.
 */
export const PALETTE = [
  "var(--color-ctp-blue)",
  "var(--color-ctp-green)",
  "var(--color-ctp-yellow)",
  "var(--color-ctp-mauve)",
  "var(--color-ctp-pink)",
  "var(--color-ctp-teal)",
  "var(--color-ctp-peach)",
  "var(--color-ctp-sky)",
];

/** Semantic zone colors (muted; crust ink passes WCAG AA on both). */
export const DONE_COLOR = "var(--color-ctp-overlay1)";
export const NOTNOW_COLOR = "var(--color-ctp-overlay2)";
export const MAYBE_COLOR = "var(--color-ctp-blue)";

/** Golden-ticket styling, shared by board cards, the golden view and dialogs. */
export const GOLD_GRADIENT =
  "linear-gradient(135deg, var(--color-ctp-yellow), var(--color-ctp-peach) 60%, var(--color-ctp-pink))";
export const GOLD_INK = "var(--color-ctp-crust)";

/** Readable name for a palette value, e.g. "var(--color-ctp-blue)" -> "blue". */
export function colorName(color: string): string {
  return color.match(/--color-ctp-([a-z0-9]+)/)?.[1] ?? color;
}
