import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AccessLevel, SEARCH_MAX_LENGTH } from '@yato/contract';
import { useEffect, useState } from 'react';
import { nextSlot, readSlots, slotName } from '~/lib/contest-problems';
import { type api, orpc } from '~/lib/orpc';
import { formatNumber } from '~/lib/time';
import { m } from '~/paraglide/messages';
import { Badge, Cluster, css, Field, Muted } from '~/ui';
import { Combobox } from '~/ui/overlays/combobox';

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
 * the slot's problems, for variants. Already listed problems are left out.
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
  const query = useSettled(typed.trim().slice(0, SEARCH_MAX_LENGTH), 250);
  const input = query ? { query } : like.length > 0 ? { like } : null;
  const result = useQuery({
    ...orpc.problem.find.queryOptions({ input: input ?? {} }),
    enabled: input !== null,
    placeholderData: keepPreviousData,
  });
  const listed = new Set(slots.flatMap(({ problemIds }) => problemIds));
  const items = input ? (result.data ?? []).filter(({ id }) => !listed.has(id)) : [];

  const empty = !input
    ? m.contest_search_empty()
    : result.isPending
      ? m.contest_search_searching()
      : query
        ? (result.data?.length ?? 0) > 0
          ? m.contest_search_all_listed()
          : m.contest_search_none()
        : m.contest_search_no_tag({ slot: slotName(slot) });

  return (
    <Cluster align="end">
      <Field label={m.contest_slot_label()}>
        <select
          className={css.inputWidth.auto}
          value={slot}
          onChange={(event) => setChosen(event.target.value)}
          aria-label={m.contest_search_slot()}>
          {slots.map((entry) => (
            <option key={entry.slot} value={entry.slot}>
              {slotName(entry.slot)}
            </option>
          ))}
          {free && <option value={free}>{m.contest_slot_new({ slot: slotName(free) })}</option>}
        </select>
      </Field>
      <div className={css.grow}>
        <Combobox<Found>
          label={m.contest_search_label()}
          placeholder={
            like.length > 0
              ? m.contest_search_placeholder_similar({ slot: slotName(slot) })
              : m.contest_search_placeholder()
          }
          items={items}
          itemKey={(problem) => problem.id}
          itemLabel={(problem) => `#${problem.id} ${problem.title}`}
          renderItem={(problem) => (
            <Cluster gap="xs">
              <Muted>#{problem.id}</Muted>
              <span>{problem.title}</span>
              {problem.contentAccess !== AccessLevel.OPEN && <Badge>{m.problem_hidden_badge()}</Badge>}
              {problem.tags.map((tag) => (
                <Badge key={tag} tone="info">
                  {tag}
                </Badge>
              ))}
              {problem.shared > 0 && (
                <Muted small>{m.contest_shared_tags({ count: formatNumber(problem.shared) })}</Muted>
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
