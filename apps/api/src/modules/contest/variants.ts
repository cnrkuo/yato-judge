/**
 * Slots and their variants. A contest's problems are grouped by tag; a tag
 * on several problems is a slot with variants, and each participant gets
 * one of them by the host number of the machine they started the exam on.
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
 * hosts get the first and odd hosts the second. A slot with one problem is
 * everyone's; one with several is nobody's until the host is known.
 */
export function variantOf<T>(variants: readonly T[], host: number | null): T | null {
  if (variants.length === 1) return variants[0] ?? null;
  if (host === null || variants.length === 0) return null;
  return variants[host % variants.length] ?? null;
}

/**
 * A tag shared by several problems in a contest without lab networks, which
 * would have no host numbers to choose by; `null` when there is none.
 */
export function repeatedTagWithoutLab(
  problems: readonly { tag: string }[],
  labNetworks: readonly string[],
): string | null {
  if (labNetworks.length > 0) return null;
  return slotsOf(problems).find((slot) => slot.variants.length > 1)?.tag ?? null;
}
