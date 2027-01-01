import { Link } from 'react-router';
import { m } from '~/paraglide/messages';
import { Cluster, css as kit, Stack } from '~/ui';
import * as css from './problem-grid.css';

type Standing = 'solved' | 'tried';

function Swatch({ standing, label }: { standing: Standing; label: string }) {
  return (
    <Cluster gap="xs">
      <span className={css.swatch[standing]} aria-hidden="true" />
      <span className={kit.small}>{label}</span>
    </Cluster>
  );
}

/**
 * Every problem number from 1 to `last`, the ones a user solved or tried
 * tinted and linked; the rest are plain digits.
 */
export function ProblemGrid({
  last,
  solved,
  tried,
}: {
  last: number;
  solved: readonly number[];
  tried: readonly number[];
}) {
  const solvedIds = new Set(solved);
  const triedIds = new Set(tried);
  const standing = (id: number): Standing | null => (solvedIds.has(id) ? 'solved' : triedIds.has(id) ? 'tried' : null);
  return (
    <Stack gap="sm">
      <Cluster gap="md">
        <Swatch standing="solved" label={m.problem_solved()} />
        <Swatch standing="tried" label={m.problem_tried()} />
      </Cluster>
      <ul className={css.grid} aria-label={m.problem_grid_label()}>
        {Array.from({ length: last }, (_, i) => {
          const id = i + 1;
          const status = standing(id);
          return (
            <li key={id}>
              {status ? (
                <Link
                  to={`/problems/${id}`}
                  className={css.cell[status]}
                  aria-label={status === 'solved' ? m.problem_aria_solved({ id }) : m.problem_aria_tried({ id })}
                  title={status === 'solved' ? m.problem_aria_solved({ id }) : m.problem_aria_tried({ id })}>
                  {id}
                </Link>
              ) : (
                <span className={css.cell.untouched}>{id}</span>
              )}
            </li>
          );
        })}
      </ul>
    </Stack>
  );
}
