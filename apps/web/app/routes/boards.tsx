import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { UserLevel } from '@yato/contract';
import { Link, useSearchParams } from 'react-router';
import { type api, prefetch } from '~/lib/api.server';
import { orpc } from '~/lib/orpc';
import { paging } from '~/lib/params';
import { unlessOnlySearchChanged } from '~/lib/revalidate';
import { m } from '~/paraglide/messages';
import { ButtonLink, Card, Empty, PageHeader, Time, useRoot } from '~/ui';
import { type Column, DataTable, Pager } from '~/ui/data-table';
import type { Route } from './+types/boards';

export async function loader({ request }: Route.LoaderArgs) {
  const input = paging(new URL(request.url).searchParams);
  return { dehydrated: await prefetch(request, (context) => [orpc.board.list.queryOptions({ input, context })]) };
}

export const shouldRevalidate = unlessOnlySearchChanged;
export const meta: Route.MetaFunction = () => [{ title: m.nav_scoreboards() }];

type Board = Awaited<ReturnType<typeof api.board.list>>['items'][number];

const columns: Column<Board>[] = [
  {
    id: 'title',
    header: m.common_scoreboard,
    fixed: true,
    sortValue: (b) => b.title.toLowerCase(),
    cell: (b) => <Link to={`/scoreboards/${b.id}`}>{b.title}</Link>,
  },
  { id: 'from', header: m.column_from, sortValue: (b) => b.startAt, cell: (b) => <Time value={b.startAt} /> },
  { id: 'until', header: m.column_until, sortValue: (b) => b.endAt, cell: (b) => <Time value={b.endAt} /> },
  {
    id: 'users',
    header: m.column_users,
    align: 'right',
    descFirst: true,
    sortValue: (b) => b.users,
    cell: (b) => b.users,
  },
  {
    id: 'problems',
    header: m.column_problems,
    align: 'right',
    descFirst: true,
    sortValue: (b) => b.problems,
    cell: (b) => b.problems,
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
        title={m.nav_scoreboards()}
        meta={m.boards_description()}
        actions={
          (user?.level ?? 0) >= UserLevel.ADMIN && (
            <ButtonLink to="/scoreboards/new" variant="primary">
              {m.board_new_title()}
            </ButtonLink>
          )
        }
      />
      <Card flush>
        <DataTable
          caption={m.nav_scoreboards()}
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
