import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ContestStyle, UserLevel } from '@yato/contract';
import { Link, useSearchParams } from 'react-router';
import { type api, prefetch } from '~/lib/api.server';
import { orpc } from '~/lib/orpc';
import { paging } from '~/lib/params';
import { unlessOnlySearchChanged } from '~/lib/revalidate';
import { formatDuration, formatNumber } from '~/lib/time';
import { m } from '~/paraglide/messages';
import { ButtonLink, Card, Empty, PageHeader, PhaseBadge, Time, useRoot } from '~/ui';
import { type Column, DataTable, Pager } from '~/ui/data-table';
import type { Route } from './+types/contests';

export async function loader({ request }: Route.LoaderArgs) {
  const input = paging(new URL(request.url).searchParams);
  return { dehydrated: await prefetch(request, (context) => [orpc.contest.list.queryOptions({ input, context })]) };
}

export const shouldRevalidate = unlessOnlySearchChanged;
export const meta: Route.MetaFunction = () => [{ title: m.contests_title() }];

type Contest = Awaited<ReturnType<typeof api.contest.list>>['items'][number];
const seconds = (contest: Contest) => (Date.parse(contest.endAt) - Date.parse(contest.startAt)) / 1000;

const columns: Column<Contest>[] = [
  {
    id: 'title',
    header: () => m.contests_column_contest(),
    fixed: true,
    sortValue: (c) => c.title.toLowerCase(),
    cell: (c) => <Link to={`/contests/${c.id}`}>{c.title}</Link>,
  },
  { id: 'status', header: () => m.contests_status(), cell: (c) => <PhaseBadge phase={c.phase} /> },
  {
    id: 'start',
    header: () => m.contests_starts(),
    descFirst: true,
    sortValue: (c) => c.startAt,
    cell: (c) => <Time value={c.startAt} />,
  },
  { id: 'length', header: () => m.contests_length(), sortValue: seconds, cell: (c) => formatDuration(seconds(c)) },
  {
    id: 'rules',
    header: () => m.contests_rules(),
    cell: (c) => (c.style === ContestStyle.IOI ? m.contest_ioi() : m.contest_icpc()),
  },
  {
    id: 'participants',
    header: () => m.contests_participants(),
    align: 'right',
    descFirst: true,
    sortValue: (c) => c.participants,
    cell: (c) => formatNumber(c.participants),
  },
];

export default function Contests() {
  const [params] = useSearchParams();
  const query = useQuery({
    ...orpc.contest.list.queryOptions({ input: paging(params) }),
    placeholderData: keepPreviousData,
  });
  const list = query.data;
  const { user } = useRoot();
  return (
    <>
      <PageHeader
        title={m.contests_title()}
        actions={
          (user?.level ?? 0) >= UserLevel.ADMIN && (
            <ButtonLink to="/contests/new" variant="primary">
              {m.contests_new()}
            </ButtonLink>
          )
        }
      />
      <Card flush>
        <DataTable
          caption={m.contests_caption()}
          data={list?.items ?? []}
          columns={columns}
          rowKey={(c) => c.id}
          stale={query.isPlaceholderData}
          empty={<Empty>{m.contests_empty()}</Empty>}
          footer={list && <Pager page={list.page} pageSize={list.pageSize} total={list.total} />}
        />
      </Card>
    </>
  );
}
