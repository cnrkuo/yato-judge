import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type Locale, UserLevel } from '@yato/contract';
import { useMemo } from 'react';
import { Form, Link, redirectDocument, useNavigation, useSearchParams } from 'react-router';
import { api, prefetch, submit } from '~/lib/api.server';
import { LOCALE_NAMES } from '~/lib/locale';
import { forgetSiteLocale } from '~/lib/locale.server';
import { orpc } from '~/lib/orpc';
import { paging } from '~/lib/params';
import { unlessOnlySearchChanged } from '~/lib/revalidate';
import { m } from '~/paraglide/messages';
import { getLocale, locales } from '~/paraglide/runtime';
import {
  Badge,
  Button,
  Card,
  CardBody,
  Cluster,
  Control,
  css,
  Empty,
  Field,
  Muted,
  Notice,
  PageHeader,
  Stack,
  Time,
  UserLink,
  useRoot,
} from '~/ui';
import { languageName } from '~/ui/code';
import { type Column, DataTable, Pager } from '~/ui/data-table';
import { Confirm, SelectBox } from '~/ui/overlays';
import type { Route } from './+types/admin';

const LEVELS: { level: UserLevel; label: () => string }[] = [
  { level: UserLevel.BANNED, label: m.level_banned },
  { level: UserLevel.UNVERIFIED, label: m.level_unverified },
  { level: UserLevel.USER, label: m.level_user },
  { level: UserLevel.ADMIN, label: m.level_admin },
  { level: UserLevel.ROOT, label: m.level_root },
];

const levelOf = (value: string) => LEVELS.find((l) => String(l.level) === value)?.level;

function usersInput(params: URLSearchParams) {
  return { ...paging(params), search: params.get('q')?.trim() || undefined };
}

export async function loader({ request }: Route.LoaderArgs) {
  const input = usersInput(new URL(request.url).searchParams);
  const dehydrated = await prefetch(request, (context) => [
    orpc.admin.listUsers.queryOptions({ input, context }),
    orpc.admin.listJudges.queryOptions({ context }),
  ]);
  return { dehydrated };
}

export const shouldRevalidate = unlessOnlySearchChanged;

/**
 * Form actions: the site's language, and creating a judge, which returns its
 * token exactly once.
 */
export async function action({ request }: Route.ActionArgs) {
  const form = await request.formData();
  if (form.get('intent') === 'site') {
    const locale = locales.find((each) => each === form.get('locale'));
    if (!locale) return { intent: 'site', ok: false as const, error: m.admin_site_bad_locale() };
    const result = await submit(request, (o) => api.admin.updateSiteSettings({ locale }, o));
    if (!result.ok) return { intent: 'site', ...result };
    forgetSiteLocale();
    // A new document: every part of the page, the shell included, in the new language.
    return redirectDocument('/admin');
  }
  const result = await submit(request, (o) => api.admin.createJudge({ name: String(form.get('name') ?? '') }, o));
  if (!result.ok) return { intent: 'judge', ...result };
  return {
    intent: 'judge',
    ok: true as const,
    message: m.admin_judge_created({ name: result.data.judge.name }),
    token: result.data.token,
  };
}

export const meta: Route.MetaFunction = () => [{ title: m.admin_title() }];

type ActionData = Route.ComponentProps['actionData'];

/** The site-wide settings: for now, the language of the interface. */
function Site({ actionData }: { actionData: ActionData }) {
  const busy = useNavigation().formData?.get('intent') === 'site';
  return (
    <Card title={m.admin_site()}>
      <Form method="post">
        <Stack gap="sm">
          {actionData?.intent === 'site' && <Notice result={actionData} />}
          <input type="hidden" name="intent" value="site" />
          <Field label={m.admin_site_language()} hint={m.admin_site_language_hint()}>
            <select className={css.inputWidth.md} name="locale" defaultValue={getLocale()}>
              {locales.map((locale: Locale) => (
                <option key={locale} value={locale}>
                  {LOCALE_NAMES[locale]}
                </option>
              ))}
            </select>
          </Field>
          <div>
            <Button busy={busy}>{m.common_save()}</Button>
          </div>
        </Stack>
      </Form>
    </Card>
  );
}

type Judge = Awaited<ReturnType<typeof api.admin.listJudges>>[number];
type AdminUser = Awaited<ReturnType<typeof api.admin.listUsers>>['items'][number];

function Judges({ actionData }: { actionData: ActionData }) {
  const queryClient = useQueryClient();
  const options = orpc.admin.listJudges.queryOptions();
  // Refresh often enough for the online indicator to mean something.
  const { data: judges = [] } = useQuery({ ...options, refetchInterval: 10_000 });
  const refresh = () => queryClient.invalidateQueries({ queryKey: options.queryKey });
  const toggle = useMutation(orpc.admin.setJudgeEnabled.mutationOptions({ onSuccess: refresh }));
  const remove = useMutation(orpc.admin.deleteJudge.mutationOptions({ onSuccess: refresh }));
  const failure = toggle.error ?? remove.error;

  const columns: Column<Judge>[] = [
    {
      id: 'name',
      header: m.column_name,
      sortValue: (j) => j.name.toLowerCase(),
      cell: (j) => <strong>{j.name}</strong>,
    },
    {
      id: 'status',
      header: m.column_status,
      cell: (j) => {
        if (!j.enabled) return <Badge>{m.admin_judge_disabled()}</Badge>;
        // Decided by the API, on its own clock: the browser's may be off.
        return j.online ? (
          <Badge tone="success">{m.admin_judge_online()}</Badge>
        ) : (
          <Badge tone="warning">{m.admin_judge_offline()}</Badge>
        );
      },
    },
    {
      id: 'languages',
      header: m.admin_column_languages,
      cell: (j) =>
        j.languages.length > 0 ? j.languages.map(languageName).join(', ') : <Muted>{m.admin_not_reported()}</Muted>,
    },
    {
      id: 'seen',
      header: m.admin_column_last_seen,
      cell: (j) => <Muted>{j.lastSeenAt ? <Time value={j.lastSeenAt} /> : m.admin_never()}</Muted>,
    },
    {
      id: 'actions',
      header: m.admin_column_actions,
      align: 'right',
      cell: (j) => (
        <Cluster justify="end">
          <Button variant="secondary" size="sm" onClick={() => toggle.mutate({ id: j.id, enabled: !j.enabled })}>
            {j.enabled ? m.admin_disable() : m.admin_enable()}
          </Button>
          <Confirm
            trigger={
              <Button variant="danger" size="sm">
                {m.common_delete()}
              </Button>
            }
            title={m.admin_delete_judge_title({ name: j.name })}
            confirmLabel={m.admin_delete_judge()}
            onConfirm={() => remove.mutate({ id: j.id })}>
            {m.admin_delete_judge_body()}
          </Confirm>
        </Cluster>
      ),
    },
  ];
  const token = actionData && 'token' in actionData ? actionData.token : null;

  return (
    <Card flush title={m.admin_judges()}>
      <CardBody>
        <Stack gap="sm">
          {actionData?.intent === 'judge' && <Notice result={actionData} />}
          {failure && <Notice result={{ ok: false, error: failure.message }} />}
          {token && (
            <div className={`${css.notice} ${css.toneFill.primary}`}>
              <strong>{m.admin_token_notice()}</strong>
              <div>
                <code className={css.preWrap}>{token}</code>
              </div>
            </div>
          )}
          <Form method="post">
            <Cluster align="end" gap="md">
              <Field label={m.admin_new_judge()}>
                <input
                  className={css.inputWidth.md}
                  name="name"
                  placeholder={m.admin_new_judge_placeholder()}
                  maxLength={64}
                  required
                />
              </Field>
              <Button>{m.admin_create_token()}</Button>
            </Cluster>
          </Form>
        </Stack>
      </CardBody>
      <DataTable
        caption={m.admin_judges()}
        data={judges}
        columns={columns}
        rowKey={(j) => j.id}
        empty={<Empty>{m.admin_no_judges()}</Empty>}
      />
    </Card>
  );
}

function Users() {
  const { user: me } = useRoot();
  const myLevel = me?.level ?? 0;
  const [params] = useSearchParams();
  const input = usersInput(params);
  const queryClient = useQueryClient();
  const query = useQuery({ ...orpc.admin.listUsers.queryOptions({ input }), placeholderData: keepPreviousData });
  const setLevel = useMutation(
    orpc.admin.setUserLevel.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries({ queryKey: orpc.admin.listUsers.key() }),
    }),
  );
  const list = query.data;

  const columns = useMemo<Column<AdminUser>[]>(
    () => [
      { id: 'id', header: '#', fixed: true, sortValue: (u) => u.id, cell: (u) => <Muted>{u.id}</Muted> },
      {
        id: 'username',
        header: m.form_username,
        fixed: true,
        sortValue: (u) => u.username.toLowerCase(),
        cell: (u) => <UserLink user={u} />,
      },
      { id: 'email', header: m.form_email, sortValue: (u) => u.email, cell: (u) => <Muted>{u.email}</Muted> },
      { id: 'nickname', header: m.form_nickname, hidden: true, cell: (u) => u.nickname },
      {
        id: 'joined',
        header: m.admin_column_joined,
        sortValue: (u) => u.createdAt,
        cell: (u) => (
          <Muted>
            <Time value={u.createdAt} />
          </Muted>
        ),
      },
      {
        id: 'level',
        header: m.admin_column_level,
        sortValue: (u) => u.level,
        cell: (u) => {
          const editable = u.id !== me?.id && u.level < myLevel;
          if (!editable) return LEVELS.find((l) => l.level === u.level)?.label();
          return (
            <SelectBox
              size="sm"
              label={m.admin_level_of({ username: u.username })}
              value={String(u.level)}
              options={LEVELS.filter((l) => l.level < myLevel).map(({ level, label }) => ({
                value: String(level),
                label: label(),
              }))}
              onChange={(value) => {
                const level = levelOf(value);
                if (level !== undefined) setLevel.mutate({ userId: u.id, level });
              }}
            />
          );
        },
      },
      {
        id: 'edit',
        header: m.admin_column_account,
        align: 'right',
        cell: (u) =>
          u.id === me?.id || u.level < myLevel ? (
            <Link to={`/admin/users/${encodeURIComponent(u.username)}`}>{m.common_edit()}</Link>
          ) : null,
      },
    ],
    [me?.id, myLevel, setLevel],
  );

  return (
    <Card flush title={list ? m.admin_users_count({ count: list.total }) : m.admin_users()}>
      {setLevel.isError && (
        <CardBody>
          <Notice result={{ ok: false, error: setLevel.error.message }} />
        </CardBody>
      )}
      <DataTable
        caption={m.admin_users()}
        data={list?.items ?? []}
        columns={columns}
        rowKey={(u) => u.id}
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
                  placeholder={m.admin_search_placeholder()}
                  aria-label={m.admin_search_label()}
                />
              </Control>
              <Button variant="secondary">{m.common_search()}</Button>
            </Cluster>
          </Form>
        }
        empty={<Empty>{m.admin_no_users()}</Empty>}
        footer={list && <Pager page={list.page} pageSize={list.pageSize} total={list.total} sizes />}
      />
    </Card>
  );
}

export default function Admin({ actionData }: Route.ComponentProps) {
  return (
    <>
      <PageHeader title={m.admin_title()} />
      <Stack gap="lg">
        <Site actionData={actionData} />
        <Judges actionData={actionData} />
        <Users />
      </Stack>
    </>
  );
}
