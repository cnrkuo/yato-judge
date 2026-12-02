/**
 * The contest form's problems text box, one problem per line as
 * `<slot> <problem id> [hidden|readonly]`, as the problem search reads and
 * extends it. Lines it cannot read are left for the server to report.
 */

export interface Slot {
  slot: string;
  problemIds: number[];
}

/** The slots written so far, in the order they first appear, with their problems. */
export function readSlots(text: string): Slot[] {
  const slots = new Map<string, number[]>();
  for (const line of text.split(/\r?\n/)) {
    const [slot, id] = line.trim().split(/\s+/);
    const problemId = Number(id);
    if (!slot || !Number.isInteger(problemId) || problemId <= 0) continue;
    const ids = slots.get(slot);
    if (ids) ids.push(problemId);
    else slots.set(slot, [problemId]);
  }
  return [...slots].map(([slot, problemIds]) => ({ slot, problemIds }));
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** The first capital letter no slot uses (in either case), or `null` when all are taken. */
export function nextSlot(slots: readonly string[]): string | null {
  const used = new Set(slots.map((slot) => slot.toUpperCase()));
  return [...LETTERS].find((letter) => !used.has(letter)) ?? null;
}

/** The text with `<slot> <problem id>` on a line of its own at the end. */
export function addProblemLine(text: string, slot: string, problemId: number): string {
  const kept = text.replace(/\s+$/, '');
  return `${kept}${kept ? '\n' : ''}${slot} ${problemId}`;
}

/** A slot as teachers name it: `pA`, `pB`. */
export const slotName = (slot: string): string => `p${slot}`;
