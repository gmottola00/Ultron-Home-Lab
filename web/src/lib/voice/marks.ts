/**
 * Colour on the answer's words without touching the page: the text belongs to
 * the markdown renderer, so the words are marked with the CSS Custom Highlight
 * API. A browser without it shows the plain answer.
 */

export type Mark = "trouble" | "rest" | "near" | "on";

/** Later ones win. The styles are `::highlight(voice-…)` in index.css. */
const ORDER: Mark[] = ["trouble", "rest", "near", "on"];

function highlight(mark: Mark): Highlight | null {
  if (!("highlights" in CSS)) return null;
  const name = `voice-${mark}`;
  let found = CSS.highlights.get(name);
  if (!found) {
    found = new Highlight();
    found.priority = ORDER.indexOf(mark);
    CSS.highlights.set(name, found);
  }
  return found;
}

/** Marks the ranges, and gives back what takes the marks away. */
export function mark(kind: Mark, ranges: (Range | null)[]): () => void {
  const set = highlight(kind);
  const mine = ranges.filter((r) => r !== null);
  mine.forEach((r) => set?.add(r));
  return () => mine.forEach((r) => set?.delete(r));
}
