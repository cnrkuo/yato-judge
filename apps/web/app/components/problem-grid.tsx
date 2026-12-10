import { Link } from 'react-router';
import { Cluster, css, Stack } from '~/ui';

type Standing = 'solved' | 'tried';

function Swatch({ standing, label }: { standing: Standing; label: string }) {
  return (
    <Cluster gap="xs">
      <span className={css.problemSwatch[standing]} aria-hidden="true" />
      <span className={css.small}>{label}</span>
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
        <Swatch standing="solved" label="Solved" />
        <Swatch standing="tried" label="Tried, unsolved" />
      </Cluster>
      <ul className={css.problemGrid} aria-label="Problems">
        {Array.from({ length: last }, (_, i) => {
          const id = i + 1;
          const status = standing(id);
          return (
            <li key={id}>
              {status ? (
                <Link
                  to={`/problems/${id}`}
                  className={css.problemCell[status]}
                  aria-label={`Problem ${id}, ${status}`}
                  title={`Problem ${id}, ${status}`}>
                  {id}
                </Link>
              ) : (
                <span className={css.problemCell.untouched}>{id}</span>
              )}
            </li>
          );
        })}
      </ul>
    </Stack>
  );
}
