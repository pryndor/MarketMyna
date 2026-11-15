/** A theme colour from the CSS variables (index.css), with a fallback.
 * Kept in its own file so reading a colour never pulls in a chart library. */
export function cssVar(name: string, fallback: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
}
