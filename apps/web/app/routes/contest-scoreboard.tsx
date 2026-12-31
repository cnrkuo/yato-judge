import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ContestPhase, ContestStyle, TeamState } from '@yato/contract';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { ContestBar } from '~/components/contest-nav';
import { type api, prefetch } from '~/lib/api.server';
import { contestNavData } from '~/lib/contest-nav';
import { orpc } from '~/lib/orpc';
import { idParam } from '~/lib/params';
import { formatDuration, formatElapsed, formatNumber } from '~/lib/time';
import { m } from '~/paraglide/messages';
import {
  Badge,
  ButtonLink,
  Callout,
  Card,
  Cluster,
  css,
  Empty,
  Muted,
  PageHeader,
  Slider,
  Stack,
  UserLink,
  useRoot,
} from '~/ui';
import { table } from '~/ui/classes';
import { type Column, DataTable } from '~/ui/data-table';
import { Tip } from '~/ui/overlays/tooltip';
import type { Route } from './+types/contest-scoreboard';

export async function loader({ request, params }: Route.LoaderArgs) {
  const id = idParam(params.id);
  const dehydrated = await prefetch(request, (context) => [
    orpc.contest.get.queryOptions({ input: { id }, context }),
    orpc.contest.scoreboard.queryOptions({ input: { id }, context }),
  ]);
  return { id, dehydrated, serverNow: new Date().toISOString() };
}

export const meta: Route.MetaFunction = () => [{ title: m.scoreboard_title() }];

type Board = Awaited<ReturnType<typeof api.contest.scoreboard>>;
type Row = Board['rows'][number];
type Cell = Row['cells'][number];

const round = (value: number) => Math.round(value * 100) / 100;

/** The replay moves in whole minutes. */
const REPLAY_STEP = 60;

/**
 * How far into the contest the replay reaches, in seconds: to the end, or
 * to the server's time while it runs; rounded up to a whole step so the
 * slider can reach it. 0 before the start.
 */
function replaySpan(contest: { startAt: string; endAt: string }, serverNow: string): number {
  const until = Math.min(Date.parse(contest.endAt), Date.parse(serverNow));
  const seconds = (until - Date.parse(contest.startAt)) / 1000;
  return Math.max(0, Math.ceil(seconds / REPLAY_STEP) * REPLAY_STEP);
}

/** `value` once it has stopped changing for `ms`: a dragged slider asks for where it stops. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/** Tint of a solved, partially solved or (so far) failed result cell. */
function cellTone(cell: Cell | undefined): string | undefined {
  if (!cell || cell.attempts === 0) return undefined;
  if (cell.accepted) return css.toneFill.success;
  return cell.score > 0 ? css.toneFill.warning : css.toneFill.danger;
}

/**
 * A cell's counted result: its value — in brackets for the first to solve
 * the problem — over the time since the contest started, linking to the
 * submission it counts.
 */
function Result({ cell, value, contestId }: { cell: Cell; value: string; contestId: number }) {
  const seconds = cell.solvedSeconds ?? 0;
  const when = m.contest_after_start({ time: formatElapsed(seconds, true) });
  return (
    <Tip label={cell.firstBlood ? m.contest_first_to_solve({ time: formatElapsed(seconds, true) }) : when}>
      <Link to={`/submissions/${cell.submissionId}?contest=${contestId}`} className={table.scoreLink}>
        <strong>{cell.firstBlood ? `[${value}]` : value}</strong>
        <span className={table.scoreCellSub}>{formatElapsed(seconds)}</span>
      </Link>
    </Tip>
  );
}

function IcpcCell({ cell, contestId }: { cell: Cell; contestId: number }) {
  if (cell.attempts === 0) return <Muted>·</Muted>;
  if (!cell.accepted || cell.submissionId === null) {
    return (
      <Tip label={m.contest_rejected_attempts({ count: formatNumber(cell.attempts) })}>
        <span>−{cell.attempts}</span>
      </Tip>
    );
  }
  return <Result cell={cell} value={`+${cell.attempts > 1 ? cell.attempts - 1 : ''}`} contestId={contestId} />;
}

function IoiCell({ cell, contestId }: { cell: Cell; contestId: number }) {
  if (cell.attempts === 0) return <Muted>·</Muted>;
  if (cell.submissionId === null) {
    return (
      <Tip label={m.contest_attempts_no_points({ count: formatNumber(cell.attempts) })}>
        <strong>0</strong>
      </Tip>
    );
  }
  return <Result cell={cell} value={formatNumber(round(cell.score))} contestId={contestId} />;
}

export default function Scoreboard({ loaderData }: Route.ComponentProps) {
  const { id, serverNow } = loaderData;
  const { user } = useRoot();
  const contest = useQuery(orpc.contest.get.queryOptions({ input: { id } })).data;
  const live = contest?.phase === ContestPhase.RUNNING;
  const span = contest ? replaySpan(contest, serverNow) : 0;
  // Seconds after the start the replay shows; null at the end, the board as it is.
  const [position, setPosition] = useState<number | null>(null);
  const replayAt = useSettled(position, 250);
  const following = replayAt === null;
  // A running contest's board refreshes itself; a replayed moment stays put.
  // The board on screen stays while the next moment loads.
  const board = useQuery({
    ...orpc.contest.scoreboard.queryOptions({ input: following ? { id } : { id, elapsedSec: replayAt } }),
    refetchInterval: live && following ? 20_000 : false,
    placeholderData: keepPreviousData,
  }).data;
  const ioi = board?.style === ContestStyle.IOI;

  const columns = useMemo<Column<Row>[]>(() => {
    if (!board) return [];
    return [
      { id: 'rank', header: () => m.scoreboard_rank(), fixed: true, sortValue: (r) => r.rank, cell: (r) => r.rank },
      {
        id: 'user',
        header: () => m.scoreboard_participant(),
        fixed: true,
        sortValue: (r) => r.user.username.toLowerCase(),
        cell: (r) => (
          <Cluster>
            <UserLink user={r.user} />
            {r.state === TeamState.UNOFFICIAL && <Badge>{m.scoreboard_unofficial()}</Badge>}
            {r.state === TeamState.HIDDEN && <Badge>{m.scoreboard_hidden()}</Badge>}
          </Cluster>
        ),
      },
      ioi
        ? {
            id: 'score',
            header: () => m.scoreboard_score(),
            align: 'right',
            descFirst: true,
            sortValue: (r) => r.score,
            cell: (r) => <strong>{formatNumber(round(r.score))}</strong>,
          }
        : {
            id: 'solved',
            header: () => m.scoreboard_solved(),
            align: 'right',
            descFirst: true,
            sortValue: (r) => r.solved,
            cell: (r) => <strong>{formatNumber(r.solved)}</strong>,
          },
      ...(ioi
        ? []
        : [
            {
              id: 'penalty',
              header: () => m.scoreboard_penalty(),
              align: 'right',
              sortValue: (r) => r.penalty,
              cell: (r) => formatNumber(r.penalty),
            } satisfies Column<Row>,
          ]),
      // The tie-breaks, in order; all but the solving time are in the column menu.
      {
        id: 'time',
        header: () => m.scoreboard_time(),
        align: 'right',
        hidden: !ioi,
        sortValue: (r) => r.solveSeconds,
        cell: (r) => formatElapsed(r.solveSeconds, true),
      },
      {
        id: 'firstBloods',
        header: () => m.scoreboard_first_solves(),
        align: 'right',
        hidden: true,
        descFirst: true,
        sortValue: (r) => r.firstBloods,
        cell: (r) => formatNumber(r.firstBloods),
      },
      {
        id: 'rejected',
        header: () => m.scoreboard_rejected(),
        align: 'right',
        hidden: true,
        sortValue: (r) => r.rejected,
        cell: (r) => formatNumber(r.rejected),
      },
      {
        id: 'runTime',
        header: () => m.scoreboard_run_time(),
        align: 'right',
        hidden: true,
        sortValue: (r) => r.runTimeMs,
        cell: (r) => m.submissions_time_ms({ count: formatNumber(r.runTimeMs) }),
      },
      {
        id: 'memory',
        header: () => m.scoreboard_memory(),
        align: 'right',
        hidden: true,
        sortValue: (r) => r.memoryKb,
        cell: (r) => m.submissions_memory_kb({ count: formatNumber(r.memoryKb) }),
      },
      ...board.problems.map(
        (problem, index): Column<Row> => ({
          id: `p${problem.problemId}`,
          header: problem.tag,
          headerNode: (
            <Tip
              label={
                problem.problemIds.length > 1
                  ? m.contest_problem_tooltip_variants({
                      accepted: formatNumber(problem.accepted),
                      attempts: formatNumber(problem.attempts),
                      ids: problem.problemIds.map(formatNumber).join(', '),
                    })
                  : m.contest_problem_tooltip({
                      accepted: formatNumber(problem.accepted),
                      attempts: formatNumber(problem.attempts),
                    })
              }>
              <Link to={`/problems/${problem.problemId}?contest=${id}`}>{problem.tag}</Link>
            </Tip>
          ),
          align: 'center',
          descFirst: true,
          sortValue: (r) => r.cells[index]?.score ?? 0,
          cellClass: (r) => `${table.scoreCell} ${cellTone(r.cells[index]) ?? ''}`,
          cell: (r) => {
            const cell = r.cells[index];
            if (!cell) return null;
            return ioi ? <IoiCell cell={cell} contestId={id} /> : <IcpcCell cell={cell} contestId={id} />;
          },
        }),
      ),
    ];
  }, [board, ioi, id]);

  if (!board || !contest) return null;
  return (
    <>
      <ContestBar contest={contestNavData(id, contest, serverNow)} current="scoreboard" />
      <PageHeader
        title={m.scoreboard_title()}
        meta={
          <>
            <Link to={`/contests/${id}`}>{contest.title}</Link>
            {live && following && m.scoreboard_updates()}
          </>
        }
        actions={
          <ButtonLink to={`/contests/${id}/scoreboard.csv`} reloadDocument download>
            {m.scoreboard_download()}
          </ButtonLink>
        }
      />
      <Stack>
        {board.frozen && <Callout>{m.scoreboard_frozen({ duration: formatDuration(contest.freezeSec) })}</Callout>}
        {span > 0 && (
          <Slider
            label={m.scoreboard_replay()}
            value={position ?? span}
            min={0}
            max={span}
            step={REPLAY_STEP}
            valueText={m.contest_after_start({ time: formatElapsed(position ?? span, true) })}
            onChange={(value) => setPosition(value >= span ? null : value)}
          />
        )}
        <Card flush>
          <DataTable
            caption={m.scoreboard_caption()}
            data={board.rows}
            columns={columns}
            rowKey={(r) => r.user.id}
            columnMenu
            highlight={(r) => r.user.id === user?.id}
            empty={<Empty>{m.scoreboard_empty()}</Empty>}
          />
        </Card>
      </Stack>
    </>
  );
}
