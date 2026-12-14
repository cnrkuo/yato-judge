import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { UserLevel } from '@yato/contract';
import { Link, useSearchParams } from 'react-router';
import { type api, prefetch } from '~/lib/api.server';
import { orpc } from '~/lib/orpc';
import { paging } from '~/lib/params';
import { unlessOnlySearchChanged } from '~/lib/revalidate';
import { formatNumber } from '~/lib/time';
import { m } from '~/paraglide/messages';
import { ButtonLink, Card, Empty, PageHeader, Time, useRoot } from '~/ui';
import { type Column, DataTable, Pager } from '~/ui/data-table';
import type { Route } from './+types/boards';

export async function loader({ request }: Route.LoaderArgs) {
  const input = paging(new URL(request.url).searchParams);
  return { dehydrated: await prefetch(request, (context) => [orpc.board.list.queryOptions({ input, context })]) };
}

export const shouldRevalidate = unlessOnlySearchChanged;
export const meta: Route.MetaFunction = () => [{ title: m.boards_title() }];

type Board = Awaited<ReturnType<typeof api.board.list>>['items'][number];

const columns: Column<Board>[] = [
  {
    id: 'title',
    header: () => m.boards_column_scoreboard(),
    fixed: true,
    sortValue: (b) => b.title.toLowerCase(),
    cell: (b) => <Link to={`/scoreboards/${b.id}`}>{b.title}</Link>,
  },
  {
    id: 'from',
    header: () => m.boards_from(),
    kind: 'numeric',
    sortValue: (b) => b.startAt,
    cell: (b) => <Time value={b.startAt} />,
  },
  {
    id: 'until',
    header: () => m.boards_until(),
    kind: 'numeric',
    sortValue: (b) => b.endAt,
    cell: (b) => <Time value={b.endAt} />,
  },
  {
    id: 'users',
    header: () => m.boards_users(),
    align: 'right',
    descFirst: true,
    sortValue: (b) => b.users,
    cell: (b) => formatNumber(b.users),
  },
  {
    id: 'problems',
    header: () => m.boards_problems(),
    align: 'right',
    descFirst: true,
    sortValue: (b) => b.problems,
    cell: (b) => formatNumber(b.problems),
  },
];

export default function Boards() {
  const [params] = useSearchParams();
  const query = useQuery({
    ...orpc.board.list.queryOptions({ input: paging(params) }),
    placeholderData: keepPreviousData,
  });
  const list = query.data;
  const { user } = useRoot();
  return (
    <>
      <PageHeader
        title={m.boards_title()}
        meta={m.boards_meta()}
        actions={
          (user?.level ?? 0) >= UserLevel.ADMIN && (
            <ButtonLink to="/scoreboards/new" variant="primary">
              {m.boards_new()}
            </ButtonLink>
          )
        }
      />
      <Card flush>
        <DataTable
          caption={m.boards_caption()}
          data={list?.items ?? []}
          columns={columns}
          rowKey={(b) => b.id}
          stale={query.isPlaceholderData}
          empty={<Empty>{m.boards_empty()}</Empty>}
          footer={list && <Pager page={list.page} pageSize={list.pageSize} total={list.total} />}
        />
      </Card>
    </>
  );
}
