import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AccessLevel, UserLevel } from '@yato/contract';
import { Form, Link, redirect, useSearchParams } from 'react-router';
import { api, prefetch, submit } from '~/lib/api.server';
import { orpc } from '~/lib/orpc';
import { paging } from '~/lib/params';
import { unlessOnlySearchChanged } from '~/lib/revalidate';
import { m } from '~/paraglide/messages';
import {
  Badge,
  Button,
  Card,
  Cluster,
  Control,
  css,
  Empty,
  Notice,
  PageHeader,
  Stack,
  useRoot,
  VerdictBadge,
} from '~/ui';
import { type Column, DataTable, Pager } from '~/ui/data-table';
import type { Route } from './+types/problems';

/** The list query for a given query string — shared by the loader and the page. */
function listInput(params: URLSearchParams) {
  return { ...paging(params), search: params.get('q')?.trim() || undefined };
}

export async function loader({ request }: Route.LoaderArgs) {
  const input = listInput(new URL(request.url).searchParams);
  return { dehydrated: await prefetch(request, (context) => [orpc.problem.list.queryOptions({ input, context })]) };
}

export const shouldRevalidate = unlessOnlySearchChanged;

/** Creates a draft problem and jumps to its editor. */
export async function action({ request }: Route.ActionArgs) {
  const form = await request.formData();
  const result = await submit(request, (o) => api.problem.create({ title: String(form.get('title') ?? '') }, o));
  return result.ok ? redirect(`/problems/${result.data.id}/edit`) : result;
}

export const meta: Route.MetaFunction = () => [{ title: m.nav_problems() }];

type Problem = Awaited<ReturnType<typeof api.problem.list>>['items'][number];

const columns: Column<Problem>[] = [
  {
    id: 'id',
    header: '#',
    fixed: true,
    sortValue: (p) => p.id,
    cell: (p) => <span className={css.muted}>{p.id}</span>,
  },
  {
    id: 'title',
    header: m.column_title,
    fixed: true,
    sortValue: (p) => p.title.toLowerCase(),
    cell: (p) => (
      <Cluster>
        <Link to={`/problems/${p.id}`}>{p.title}</Link>
        {p.contentAccess !== AccessLevel.OPEN && <Badge>{m.problems_hidden_badge()}</Badge>}
      </Cluster>
    ),
  },
  {
    id: 'solved',
    header: m.column_solved_by,
    align: 'right',
    descFirst: true,
    sortValue: (p) => p.acceptedUsers,
    cell: (p) => p.acceptedUsers,
  },
  {
    id: 'rate',
    header: m.column_ac_rate,
    align: 'right',
    descFirst: true,
    sortValue: (p) => (p.submissions ? p.accepted / p.submissions : -1),
    cell: (p) => (p.submissions ? `${((100 * p.accepted) / p.submissions).toFixed(1)}%` : '—'),
  },
  {
    id: 'submissions',
    header: m.column_submissions,
    align: 'right',
    descFirst: true,
    hidden: true,
    sortValue: (p) => p.submissions,
    cell: (p) => <Link to={`/submissions?problem=${p.id}`}>{p.submissions}</Link>,
  },
  {
    id: 'mine',
    header: m.column_you,
    sortValue: (p) => p.myVerdict ?? 999,
    cell: (p) => p.myVerdict !== null && <VerdictBadge verdict={p.myVerdict} />,
  },
];

export default function Problems({ actionData }: Route.ComponentProps) {
  const [params] = useSearchParams();
  const input = listInput(params);
  const query = useQuery({ ...orpc.problem.list.queryOptions({ input }), placeholderData: keepPreviousData });
  const list = query.data;
  const { user } = useRoot();
  const isAdmin = (user?.level ?? 0) >= UserLevel.ADMIN;

  return (
    <>
      <PageHeader title={m.nav_problems()} meta={list && m.problems_count({ count: list.total })} />
      <Stack>
        {isAdmin && (
          <Card>
            <Form method="post">
              <Stack gap="sm">
                <Notice result={actionData} />
                <Cluster>
                  <Control>
                    <input
                      className={css.grow}
                      name="title"
                      placeholder={m.problems_new_placeholder()}
                      aria-label={m.problems_new_label()}
                      maxLength={200}
                      required
                    />
                  </Control>
                  <Button>{m.problems_create()}</Button>
                </Cluster>
              </Stack>
            </Form>
          </Card>
        )}

        <Card flush>
          <DataTable
            caption={m.nav_problems()}
            data={list?.items ?? []}
            columns={columns}
            rowKey={(p) => p.id}
            columnMenu
            stale={query.isPlaceholderData}
            toolbar={
              <Form method="get" role="search">
                <Cluster>
                  <Control>
                    <input
                      className={css.inputWidth.md}
                      type="search"
                      name="q"
                      defaultValue={input.search ?? ''}
                      placeholder={m.problems_search_placeholder()}
                      aria-label={m.problems_search_label()}
                    />
                  </Control>
                  <Button variant="secondary">{m.common_search()}</Button>
                </Cluster>
              </Form>
            }
            empty={<Empty>{input.search ? m.problems_no_match() : m.home_no_problems()}</Empty>}
            footer={list && <Pager page={list.page} pageSize={list.pageSize} total={list.total} sizes />}
          />
        </Card>
      </Stack>
    </>
  );
}
