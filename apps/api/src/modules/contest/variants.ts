/**
 * Slots and their variants. A contest's problems are grouped by tag; a tag
 * on several problems is a slot with variants, and each participant gets
 * one of them by their host number (the last part of their allowed IP).
 */

export interface Slot<T> {
  tag: string;
  /** In the contest's order; one for an ordinary slot. */
  variants: T[];
}

/** The contest's problems grouped by tag, in the order the tags first appear. */
export function slotsOf<T extends { tag: string }>(rows: readonly T[]): Slot<T>[] {
  const slots = new Map<string, T[]>();
  for (const row of rows) {
    const variants = slots.get(row.tag);
    if (variants) variants.push(row);
    else slots.set(row.tag, [row]);
  }
  return [...slots].map(([tag, variants]) => ({ tag, variants }));
}

/**
 * The variant a participant gets: `host mod N`, so with two variants even
 * hosts get the first and odd hosts the second. Without a host number (no
 * allowed IP) a participant gets the first.
 */
export function variantOf<T>(variants: readonly T[], host: number | null): T | null {
  return variants[(host ?? 0) % Math.max(variants.length, 1)] ?? null;
}
