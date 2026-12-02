import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AccessLevel } from '@yato/contract';
import { useEffect, useState } from 'react';
import { nextSlot, readSlots, slotName } from '~/lib/contest-problems';
import { type api, orpc } from '~/lib/orpc';
import { Badge, Cluster, Control, css, Muted } from '~/ui';
import { Combobox } from '~/ui/overlays';

/** `value` once it has stayed the same for `ms`. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

type Found = Awaited<ReturnType<typeof api.problem.find>>[number];

/**
 * The contest editor's problem search, above the problems text box: choose
 * a slot, find a problem by title, tag or number, and `onAdd` writes it
 * into the slot. With nothing typed, it suggests problems sharing tags with
 * the slot's problems, for variants. Problems already listed are left out.
 */
export function ProblemSearch({ text, onAdd }: { text: string; onAdd: (slot: string, problemId: number) => void }) {
  const slots = readSlots(text);
  const free = nextSlot(slots.map(({ slot }) => slot));
  const [chosen, setChosen] = useState<string | null>(null);
  // The chosen slot while it can still be offered; otherwise a new one, or the last.
  const slot =
    (chosen !== null && (chosen === free || slots.some(({ slot }) => slot === chosen)) ? chosen : null) ??
    free ??
    slots.at(-1)?.slot ??
    'A';
  const like = slots.find((entry) => entry.slot === slot)?.problemIds ?? [];

  const [typed, setTyped] = useState('');
  const query = useSettled(typed.trim(), 250);
  const input = query ? { query } : like.length > 0 ? { like } : null;
  const result = useQuery({
    ...orpc.problem.find.queryOptions({ input: input ?? {} }),
    enabled: input !== null,
    placeholderData: keepPreviousData,
  });
  const listed = new Set(slots.flatMap(({ problemIds }) => problemIds));
  const items = input ? (result.data ?? []).filter(({ id }) => !listed.has(id)) : [];

  const empty = !input
    ? 'Type a title, tag or problem number.'
    : result.isPending
      ? 'Searching…'
      : query
        ? (result.data?.length ?? 0) > 0
          ? 'Every match is already in the contest.'
          : 'No problems match.'
        : `No other problems share a tag with ${slotName(slot)}'s. Type to search.`;

  return (
    <Cluster>
      <Control>
        <select
          className={css.inputWidth.auto}
          value={slot}
          onChange={(event) => setChosen(event.target.value)}
          aria-label="Slot to add the problem to">
          {slots.map((entry) => (
            <option key={entry.slot} value={entry.slot}>
              {slotName(entry.slot)}
            </option>
          ))}
          {free && <option value={free}>{slotName(free)} (new)</option>}
        </select>
      </Control>
      <div className={css.grow}>
        <Combobox<Found>
          label="Find a problem to add"
          placeholder={
            like.length > 0 ? `Similar to ${slotName(slot)}, or type a title, tag or number` : 'Title, tag or number'
          }
          items={items}
          itemKey={(problem) => problem.id}
          itemLabel={(problem) => `#${problem.id} ${problem.title}`}
          renderItem={(problem) => (
            <Cluster gap="xs">
              <Muted>#{problem.id}</Muted>
              <span>{problem.title}</span>
              {problem.contentAccess !== AccessLevel.OPEN && <Badge>hidden</Badge>}
              {problem.tags.map((tag) => (
                <Badge key={tag} tone="info">
                  {tag}
                </Badge>
              ))}
              {problem.shared > 0 && (
                <Muted small>
                  {problem.shared} shared tag{problem.shared === 1 ? '' : 's'}
                </Muted>
              )}
            </Cluster>
          )}
          onPick={(problem) => {
            onAdd(slot, problem.id);
            setChosen(slot);
            setTyped('');
          }}
          inputValue={typed}
          onInputValueChange={setTyped}
          empty={empty}
        />
      </div>
    </Cluster>
  );
}
