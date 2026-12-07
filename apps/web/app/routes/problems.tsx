import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AccessLevel, UserLevel } from '@yato/contract';
import { Form, Link, redirect, useSearchParams } from 'react-router';
import { api, load, prefetch, submit } from '~/lib/api.server';
import { orpc } from '~/lib/orpc';
import { paging, tagsParam, withTags } from '~/lib/params';
import { unlessOnlySearchChanged } from '~/lib/revalidate';
import {
  Badge,
  Button,
  Card,
  Cluster,
  Control,
  css,
  Empty,
  Muted,
  Notice,
  PageHeader,
  Stack,
  useRoot,
  VerdictBadge,
} from '~/ui';
import { type Column, DataTable, Pager } from '~/ui/data-table';
import type { Route } from './+types/problems';

/**
 * The list query for a given query string — shared by the loader and the
 * page. Tags are administrators' notes, so only they filter by them.
 */
function listInput(params: URLSearchParams, isAdmin: boolean) {
  const tags = isAdmin ? tagsParam(params) : [];
  return { ...paging(params), search: params.get('q')?.trim() || undefined, ...(tags.length > 0 && { tags }) };
}

export async function loader({ request }: Route.LoaderArgs) {
  const me = await load(request, (o) => api.auth.me(undefined, o));
  const isAdmin = (me?.level ?? 0) >= UserLevel.ADMIN;
  const input = listInput(new URL(request.url).searchParams, isAdmin);
  return {
    dehydrated: await prefetch(request, (context) => [
      orpc.problem.list.queryOptions({ input, context }),
      ...(isAdmin ? [orpc.problem.tags.queryOptions({ context })] : []),
    ]),
  };
}

export const shouldRevalidate = unlessOnlySearchChanged;

/** Creates a draft problem and jumps to its editor. */
export async function action({ request }: Route.ActionArgs) {
  const form = await request.formData();
  const result = await submit(request, (o) => api.problem.create({ title: String(form.get('title') ?? '') }, o));
  return result.ok ? redirect(`/problems/${result.data.id}/edit`) : result;
}

export const meta: Route.MetaFunction = () => [{ title: 'Problems' }];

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
    header: 'Title',
    fixed: true,
    sortValue: (p) => p.title.toLowerCase(),
    cell: (p) => (
      <Cluster>
        <Link to={`/problems/${p.id}`}>{p.title}</Link>
        {p.contentAccess !== AccessLevel.OPEN && <Badge>hidden</Badge>}
      </Cluster>
    ),
  },
  {
    id: 'solved',
    header: 'Solved by',
    align: 'right',
    descFirst: true,
    sortValue: (p) => p.acceptedUsers,
    cell: (p) => p.acceptedUsers,
  },
  {
    id: 'rate',
    header: 'Accepted %',
    align: 'right',
    descFirst: true,
    sortValue: (p) => (p.submissions ? p.accepted / p.submissions : -1),
    cell: (p) => (p.submissions ? `${((100 * p.accepted) / p.submissions).toFixed(1)}%` : '—'),
  },
  {
    id: 'submissions',
    header: 'Submissions',
    align: 'right',
    descFirst: true,
    hidden: true,
    sortValue: (p) => p.submissions,
    cell: (p) => <Link to={`/submissions?problem=${p.id}`}>{p.submissions}</Link>,
  },
  {
    id: 'mine',
    header: 'You',
    sortValue: (p) => p.myVerdict ?? 999,
    cell: (p) => p.myVerdict !== null && <VerdictBadge verdict={p.myVerdict} />,
  },
];

/** Administrators' tags column: each tag narrows the list to it. */
function tagColumn(params: URLSearchParams, active: readonly string[]): Column<Problem> {
  return {
    id: 'tags',
    header: 'Tags',
    sortValue: (p) => p.tags.join(', '),
    cell: (p) => (
      <Cluster gap="xs">
        {p.tags.map((tag) => (
          <Link key={tag} to={`?${withTags(params, active.includes(tag) ? active : [...active, tag])}`}>
            <Badge tone={active.includes(tag) ? 'primary' : 'neutral'}>{tag}</Badge>
          </Link>
        ))}
      </Cluster>
    ),
  };
}

export default function Problems({ actionData }: Route.ComponentProps) {
  const [params] = useSearchParams();
  const { user } = useRoot();
  const isAdmin = (user?.level ?? 0) >= UserLevel.ADMIN;
  const input = listInput(params, isAdmin);
  const query = useQuery({ ...orpc.problem.list.queryOptions({ input }), placeholderData: keepPreviousData });
  const list = query.data;
  const tagCounts = useQuery({ ...orpc.problem.tags.queryOptions(), enabled: isAdmin }).data ?? [];
  const active = input.tags ?? [];
  const tableColumns = isAdmin ? [...columns.slice(0, 2), tagColumn(params, active), ...columns.slice(2)] : columns;

  return (
    <>
      <PageHeader title="Problems" meta={list && `${list.total} problem${list.total === 1 ? '' : 's'}`} />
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
                      placeholder="Title of a new problem"
                      aria-label="New problem title"
                      maxLength={200}
                      required
                    />
                  </Control>
                  <Button>Create problem</Button>
                </Cluster>
              </Stack>
            </Form>
          </Card>
        )}

        <Card flush>
          <DataTable
            caption="Problems"
            data={list?.items ?? []}
            columns={tableColumns}
            rowKey={(p) => p.id}
            columnMenu
            stale={query.isPlaceholderData}
            toolbar={
              <Form method="get" role="search">
                <Stack gap="sm">
                  <Cluster>
                    <Control>
                      <input
                        className={css.inputWidth.md}
                        type="search"
                        name="q"
                        defaultValue={input.search ?? ''}
                        placeholder={isAdmin ? 'Search titles and tags' : 'Search titles'}
                        aria-label="Search problems"
                      />
                    </Control>
                    {isAdmin && (
                      <>
                        {active.map((tag) => (
                          <input key={tag} type="hidden" name="tag" value={tag} />
                        ))}
                        <select
                          key={active.join(',')}
                          className={`${css.select} ${css.inputWidth.auto}`}
                          name="tag"
                          defaultValue=""
                          aria-label="Filter by tag">
                          <option value="">{active.length > 0 ? 'Add tag…' : 'Any tag'}</option>
                          {tagCounts
                            .filter(({ tag }) => !active.includes(tag))
                            .map(({ tag, problems }) => (
                              <option key={tag} value={tag}>
                                {tag} ({problems})
                              </option>
                            ))}
                        </select>
                      </>
                    )}
                    <Button variant="secondary">Search</Button>
                  </Cluster>
                  {active.length > 0 && (
                    <Cluster gap="xs">
                      <Muted small>Tagged</Muted>
                      {active.map((tag) => (
                        <Link
                          key={tag}
                          to={`?${withTags(
                            params,
                            active.filter((other) => other !== tag),
                          )}`}
                          aria-label={`Remove the tag filter ${tag}`}>
                          <Badge tone="primary">{tag} ✕</Badge>
                        </Link>
                      ))}
                    </Cluster>
                  )}
                </Stack>
              </Form>
            }
            empty={
              <Empty>
                {input.search || active.length > 0
                  ? 'No problems match your search.'
                  : 'No problems have been published yet.'}
              </Empty>
            }
            footer={list && <Pager page={list.page} pageSize={list.pageSize} total={list.total} sizes />}
          />
        </Card>
      </Stack>
    </>
  );
}
