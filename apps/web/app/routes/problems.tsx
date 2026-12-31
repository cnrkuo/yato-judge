import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AccessLevel, SEARCH_MAX_LENGTH, UserLevel } from '@yato/contract';
import { Form, Link, redirect, useSearchParams } from 'react-router';
import { api, load, prefetch, submit } from '~/lib/api.server';
import { orpc } from '~/lib/orpc';
import { paging, tagsParam, textParam, withTags } from '~/lib/params';
import { unlessOnlySearchChanged } from '~/lib/revalidate';
import { formatNumber, formatPercent } from '~/lib/time';
import { m } from '~/paraglide/messages';
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  Cluster,
  Control,
  css,
  Empty,
  FormFooter,
  Muted,
  Notice,
  PageHeader,
  Stack,
  useRoot,
  VerdictBadge,
} from '~/ui';
import { type Column, DataTable, Pager } from '~/ui/data-table';
import { Dialog, dialogFocus } from '~/ui/overlays/popover';
import type { Route } from './+types/problems';

/**
 * The list query for a given query string — shared by the loader and the
 * page. Tags are administrators' notes, so only they filter by them.
 */
function listInput(params: URLSearchParams, isAdmin: boolean) {
  const tags = isAdmin ? tagsParam(params) : [];
  return { ...paging(params), search: textParam(params, 'q', SEARCH_MAX_LENGTH), ...(tags.length > 0 && { tags }) };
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

export const meta: Route.MetaFunction = () => [{ title: m.problems_title() }];

type Problem = Awaited<ReturnType<typeof api.problem.list>>['items'][number];

const columns: Column<Problem>[] = [
  {
    id: 'id',
    header: '#',
    fixed: true,
    kind: 'id',
    sortValue: (p) => p.id,
    cell: (p) => p.id,
  },
  {
    id: 'title',
    header: () => m.ui_title(),
    fixed: true,
    sortValue: (p) => p.title.toLowerCase(),
    cell: (p) => (
      <Cluster>
        <Link to={`/problems/${p.id}`}>{p.title}</Link>
        {p.contentAccess !== AccessLevel.OPEN && <Badge>{m.problem_hidden_badge()}</Badge>}
      </Cluster>
    ),
  },
  {
    id: 'solved',
    header: () => m.problems_solved_by(),
    align: 'right',
    descFirst: true,
    sortValue: (p) => p.acceptedUsers,
    cell: (p) => formatNumber(p.acceptedUsers),
  },
  {
    id: 'rate',
    header: () => m.problems_accepted_rate(),
    align: 'right',
    descFirst: true,
    sortValue: (p) => (p.submissions ? p.accepted / p.submissions : -1),
    cell: (p) => (p.submissions ? formatPercent(p.accepted / p.submissions) : '—'),
  },
  {
    id: 'submissions',
    header: () => m.problems_submissions(),
    align: 'right',
    descFirst: true,
    hidden: true,
    sortValue: (p) => p.submissions,
    cell: (p) => <Link to={`/submissions?problem=${p.id}`}>{formatNumber(p.submissions)}</Link>,
  },
  {
    id: 'mine',
    header: () => m.problems_you(),
    sortValue: (p) => p.myVerdict ?? 999,
    cell: (p) => p.myVerdict !== null && <VerdictBadge verdict={p.myVerdict} />,
  },
];

/** Administrators' tags column: each tag narrows the list to it. */
function tagColumn(params: URLSearchParams, active: readonly string[]): Column<Problem> {
  return {
    id: 'tags',
    header: () => m.problems_tags(),
    sortValue: (p) => p.tags.join(', '),
    cell: (p) => (
      <Cluster gap="xs">
        {p.tags.map((tag) => (
          <Link key={tag} to={`?${withTags(params, active.includes(tag) ? active : [...active, tag])}`}>
            <Badge active={active.includes(tag)}>{tag}</Badge>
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
      <PageHeader
        title={m.problems_title()}
        meta={list && m.problems_count({ count: formatNumber(list.total) })}
        actions={
          isAdmin && (
            <>
              <ButtonLink to="/problems/import">{m.problems_import_package()}</ButtonLink>
              <Dialog id="new-problem" trigger={m.problems_new()} title={m.problems_new()}>
                <Form method="post">
                  <Stack gap="sm">
                    <Control>
                      <input
                        name="title"
                        {...dialogFocus}
                        placeholder={m.problems_new_placeholder()}
                        aria-label={m.problems_new_label()}
                        maxLength={200}
                        required
                      />
                    </Control>
                    <FormFooter>
                      <Button>{m.problems_create()}</Button>
                    </FormFooter>
                  </Stack>
                </Form>
              </Dialog>
            </>
          )
        }
      />
      <Stack>
        <Notice result={actionData} />

        <Card flush>
          <DataTable
            caption={m.problems_caption()}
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
                        maxLength={SEARCH_MAX_LENGTH}
                        defaultValue={input.search ?? ''}
                        placeholder={isAdmin ? m.problems_search_placeholder_admin() : m.problems_search_placeholder()}
                        aria-label={m.problems_search_label()}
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
                          aria-label={m.problems_filter_tag()}>
                          <option value="">{active.length > 0 ? m.problems_add_tag() : m.problems_any_tag()}</option>
                          {tagCounts
                            .filter(({ tag }) => !active.includes(tag))
                            .map(({ tag, problems }) => (
                              <option key={tag} value={tag}>
                                {m.problems_tag_option({ tag, count: formatNumber(problems) })}
                              </option>
                            ))}
                        </select>
                      </>
                    )}
                    <Button variant="secondary">{m.problems_search()}</Button>
                  </Cluster>
                  {active.length > 0 && (
                    <Cluster gap="xs">
                      <Muted small>{m.problems_tagged()}</Muted>
                      {active.map((tag) => (
                        <Link
                          key={tag}
                          to={`?${withTags(
                            params,
                            active.filter((other) => other !== tag),
                          )}`}
                          aria-label={m.problems_remove_tag({ tag })}>
                          <Badge active>{tag} ✕</Badge>
                        </Link>
                      ))}
                    </Cluster>
                  )}
                </Stack>
              </Form>
            }
            empty={<Empty>{input.search || active.length > 0 ? m.problems_empty_search() : m.problems_empty()}</Empty>}
            footer={list && <Pager page={list.page} pageSize={list.pageSize} total={list.total} sizes />}
          />
        </Card>
      </Stack>
    </>
  );
}
