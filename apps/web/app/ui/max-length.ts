/** One change as Monaco reports it: `rangeLength` characters at `rangeOffset` replaced by `text`. */
export interface ContentChange {
  rangeOffset: number;
  rangeLength: number;
  text: string;
}

/** A stretch of the text, by offset. */
interface Span {
  start: number;
  length: number;
}

/**
 * The inserted stretches after one more change: those it does not touch
 * move with the text, and those it touches join what it inserts, keeping
 * only their parts outside the range it replaced.
 */
function applyChange(spans: readonly Span[], change: ContentChange): Span[] {
  const from = change.rangeOffset;
  const to = from + change.rangeLength;
  const shift = change.text.length - change.rangeLength;
  let joined: Span = { start: from, length: change.text.length };
  const next: Span[] = [];
  for (const span of spans) {
    const end = span.start + span.length;
    if (end < from) {
      next.push(span);
    } else if (span.start > to) {
      next.push({ start: span.start + shift, length: span.length });
    } else {
      const before = Math.max(0, from - span.start);
      const after = Math.max(0, end - to);
      joined = { start: Math.min(joined.start, span.start), length: joined.length + before + after };
    }
  }
  if (joined.length > 0) next.push(joined);
  return next.sort((a, b) => a.start - b.start);
}

/**
 * What to cut so a batch of edits leaves the text `excess` characters
 * shorter: the end of what they inserted, as a textarea with `maxLength`
 * would never have let it in, and never the text that was there before.
 *
 * `events` are the changes of each edit in order, each against the text the
 * previous one left (Monaco reports a typed run as one edit per character).
 * Offsets in the result are in the text after the batch, from the end of the
 * text back to its start.
 */
export function overflow(
  events: readonly (readonly ContentChange[])[],
  excess: number,
): { offset: number; length: number }[] {
  let spans: Span[] = [];
  for (const changes of events) {
    // From the end back, so each change's offsets still hold when it is applied.
    for (const change of [...changes].sort((a, b) => b.rangeOffset - a.rangeOffset)) {
      spans = applyChange(spans, change);
    }
  }
  const cuts: { offset: number; length: number }[] = [];
  let left = excess;
  for (const { start, length } of spans.reverse()) {
    if (left <= 0) break;
    const cut = Math.min(left, length);
    cuts.push({ offset: start + length - cut, length: cut });
    left -= cut;
  }
  return cuts;
}
