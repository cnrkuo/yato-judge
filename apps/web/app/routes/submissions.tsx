import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { USERNAME_MAX_LENGTH, Verdict } from '@yato/contract';
import { Form, Link, useSearchParams } from 'react-router';
import { ContestBar, inContest } from '~/components/contest-nav';
import { type api, prefetch } from '~/lib/api.server';
import { contestNav } from '~/lib/contest-nav.server';
import { verdictLabel } from '~/lib/labels';
import { orpc } from '~/lib/orpc';
import { paging, positive, textParam } from '~/lib/params';
import { unlessOnlySearchChanged } from '~/lib/revalidate';
import { formatNumber } from '~/lib/time';
import { m } from '~/paraglide/messages';
import {
  Button,
  Card,
  Cluster,
  ControlLink,
  css,
  Empty,
  Field,
  Muted,
  PageHeader,
  Time,
  UserLink,
  VerdictBadge,
} from '~/ui';
import { languageName } from '~/ui/code';
import { type Column, DataTable, Pager } from '~/ui/data-table';
import type { Route } from './+types/submissions';

const verdicts = Object.values(Verdict);
const isPending = (verdict: Verdict) => verdict === Verdict.Q || verdict === Verdict.JUDGING;

/** The list query for a given query string — shared by the loader and the page. */
function listInput(params: URLSearchParams) {
  return {
    ...paging(params),
    problemId: positive(params.get('problem')),
    username: textParam(params, 'user', USERNAME_MAX_LENGTH),
    verdict: verdicts.find((verdict) => String(verdict) === params.get('verdict')),
    contestId: positive(params.get('contest')),
  };
}

export async function loader({ request }: Route.LoaderArgs) {
  const input = listInput(new URL(request.url).searchParams);
  const [dehydrated, contest] = await Promise.all([
    prefetch(request, (context) => [orpc.submission.list.queryOptions({ input, context })]),
    contestNav(request),
  ]);
  return { dehydrated, contest };
}

export const shouldRevalidate = unlessOnlySearchChanged;

export const meta: Route.MetaFunction = () => [{ title: m.submissions_title() }];

type Submission = Awaited<ReturnType<typeof api.submission.list>>['items'][number];

const columns: Column<Submission>[] = [
  { id: 'id', header: '#', fixed: true, kind: 'id', cell: (s) => <Link to={`/submissions/${s.id}`}>{s.id}</Link> },
  {
    id: 'when',
    header: () => m.submissions_when(),
    kind: 'numeric',
    cell: (s) => (
      <Muted>
        <Time value={s.createdAt} />
      </Muted>
    ),
  },
  { id: 'user', header: () => m.submissions_user(), cell: (s) => <UserLink user={s.user} /> },
  {
    id: 'problem',
    header: () => m.submissions_problem(),
    fixed: true,
    cell: (s) => (
      <Link to={`/problems/${s.problem.id}`}>
        {s.problem.id}. {s.problem.title}
      </Link>
    ),
  },
  {
    id: 'verdict',
    header: () => m.submissions_verdict(),
    fixed: true,
    cell: (s) => <VerdictBadge verdict={s.verdict} />,
  },
  {
    id: 'score',
    header: () => m.submissions_score(),
    align: 'right',
    descFirst: true,
    sortValue: (s) => s.score,
    cell: (s) => formatNumber(Math.round(s.score * 100) / 100),
  },
  {
    id: 'time',
    header: () => m.submissions_time(),
    align: 'right',
    sortValue: (s) => s.timeMs,
    cell: (s) => m.submissions_time_ms({ count: formatNumber(s.timeMs) }),
  },
  {
    id: 'memory',
    header: () => m.submissions_memory(),
    align: 'right',
    sortValue: (s) => s.memoryKb,
    cell: (s) => m.submissions_memory_kb({ count: formatNumber(s.memoryKb) }),
  },
  { id: 'language', header: () => m.submissions_language(), cell: (s) => <Muted>{languageName(s.language)}</Muted> },
];

export default function Submissions({ loaderData }: Route.ComponentProps) {
  const { contest } = loaderData;
  const [params] = useSearchParams();
  const input = listInput(params);
  const query = useQuery({
    ...orpc.submission.list.queryOptions({ input }),
    placeholderData: keepPreviousData,
    // Keep the list live while anything on it is still being judged.
    refetchInterval: (current) => (current.state.data?.items.some((s) => isPending(s.verdict)) ? 2000 : false),
  });
  const list = query.data;
  const filtered = input.problemId !== undefined || input.username !== undefined || input.verdict !== undefined;
  // In a contest, filtering and clearing stay within it.
  const clearTo = contest ? `/submissions${inContest(contest)}` : '/submissions';

  return (
    <>
      {contest && <ContestBar contest={contest} current="submissions" />}
      <PageHeader title={contest ? m.submissions_in_contest({ contest: contest.title }) : m.submissions_title()} />
      <Card flush>
        <DataTable
          caption={m.submissions_caption()}
          data={list?.items ?? []}
          columns={columns}
          rowKey={(s) => s.id}
          columnMenu
          stale={query.isPlaceholderData}
          toolbar={
            // A plain GET form: the filters live in the URL and work without JavaScript.
            <Form method="get" key={params.toString()}>
              {input.contestId !== undefined && <input type="hidden" name="contest" value={input.contestId} />}
              <Cluster align="end" gap="md">
                <Field label={m.submissions_problem_number()}>
                  <input
                    className={css.inputWidth.xs}
                    name="problem"
                    inputMode="numeric"
                    defaultValue={input.problemId ?? ''}
                  />
                </Field>
                <Field label={m.submissions_username()}>
                  <input
                    className={css.inputWidth.sm}
                    name="user"
                    maxLength={USERNAME_MAX_LENGTH}
                    defaultValue={input.username ?? ''}
                  />
                </Field>
                <Field label={m.submissions_verdict()}>
                  <select className={css.inputWidth.auto} name="verdict" defaultValue={input.verdict ?? ''}>
                    <option value="">{m.ui_any()}</option>
                    {verdicts.map((verdict) => (
                      <option key={verdict} value={verdict}>
                        {verdictLabel(verdict)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Button variant="secondary">{m.submissions_filter()}</Button>
                {filtered && <ControlLink to={clearTo}>{m.submissions_clear_filters()}</ControlLink>}
              </Cluster>
            </Form>
          }
          empty={<Empty>{filtered ? m.submissions_empty_filtered() : m.submissions_empty()}</Empty>}
          footer={list && <Pager page={list.page} pageSize={list.pageSize} total={list.total} sizes />}
        />
      </Card>
    </>
  );
}
