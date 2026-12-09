import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UserLevel } from '@yato/contract';
import { useMemo } from 'react';
import { Form, Link, useNavigation, useSearchParams, useSubmit } from 'react-router';
import { api, prefetch, submit } from '~/lib/api.server';
import { checkImport, parseImport } from '~/lib/import-users';
import { orpc } from '~/lib/orpc';
import { paging } from '~/lib/params';
import { unlessOnlySearchChanged } from '~/lib/revalidate';
import {
  Badge,
  Button,
  Callout,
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
  Switch,
  Time,
  UserLink,
  useRoot,
} from '~/ui';
import { languageName } from '~/ui/code';
import { type Column, DataTable, Pager } from '~/ui/data-table';
import { Confirm, SelectBox } from '~/ui/overlays';
import type { Route } from './+types/admin';

const LEVELS: { level: UserLevel; label: string }[] = [
  { level: UserLevel.BANNED, label: 'Banned' },
  { level: UserLevel.UNVERIFIED, label: 'Unverified' },
  { level: UserLevel.USER, label: 'User' },
  { level: UserLevel.ADMIN, label: 'Administrator' },
  { level: UserLevel.ROOT, label: 'Site owner' },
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
    orpc.admin.siteSettings.queryOptions({ context }),
  ]);
  return { dehydrated };
}

export const shouldRevalidate = unlessOnlySearchChanged;

/** At most this many users per import, as the API takes them. */
const IMPORT_MAX = 300;
/** Far more than 300 lines need; anything bigger is not a user list. */
const IMPORT_FILE_MAX_BYTES = 512 * 1024;

type Problem = { line: number; message: string };

/**
 * Form actions: the IP restriction switch, clearing every rate limit (the
 * site owner only), the bulk import, and creating a judge, which returns its
 * token exactly once.
 */
export async function action({ request }: Route.ActionArgs) {
  const form = await request.formData();
  const intent = form.get('intent');

  if (intent === 'restriction') {
    const on = form.get('ipRestriction') === 'on';
    const result = await submit(request, (o) => api.admin.updateSiteSettings({ ipRestriction: on }, o));
    return { intent: 'restriction' as const, ...result };
  }

  if (intent === 'limits') {
    const result = await submit(request, (o) => api.admin.resetAllRateLimits(undefined, o));
    return { intent: 'limits' as const, ...result, message: 'Every rate limit has been cleared.' };
  }

  if (intent === 'import') {
    // A chosen file is used instead of the pasted text.
    const file = form.get('file');
    if (file instanceof File && file.size > IMPORT_FILE_MAX_BYTES) {
      return {
        intent: 'import' as const,
        ok: false as const,
        error: `The file is too large; the limit is ${Math.round(IMPORT_FILE_MAX_BYTES / 1024)} KB.`,
        problems: [],
        text: '',
      };
    }
    const text = file instanceof File && file.size > 0 ? await file.text() : String(form.get('users') ?? '');
    const refuse = (error: string, problems: Problem[] = []) => ({
      intent: 'import' as const,
      ok: false as const,
      error,
      problems,
      text,
    });
    const parsed = parseImport(text);
    const problems = [...parsed.errors, ...checkImport(parsed.users)].sort((a, b) => a.line - b.line);
    if (problems.length > 0) return refuse('Nothing was imported. Fix these lines and import again:', problems);
    if (parsed.users.length === 0) return refuse('Choose a file or paste at least one line to import.');
    if (parsed.users.length > IMPORT_MAX) return refuse(`Import at most ${IMPORT_MAX} users at a time.`);
    const result = await submit(request, (o) =>
      api.admin.importUsers({ users: parsed.users.map(({ line: _, ...user }) => user) }, o),
    );
    if (!result.ok) return refuse(result.error);
    if (result.data.errors.length > 0) {
      const byLine = result.data.errors.map(({ index, message }) => ({
        line: parsed.users[index]?.line ?? 0,
        message: message.charAt(0).toLowerCase() + message.slice(1),
      }));
      return refuse('Nothing was imported. Fix these lines and import again:', byLine);
    }
    const created = result.data.created;
    return {
      intent: 'import' as const,
      ok: true as const,
      message: `Created ${created} account${created === 1 ? '' : 's'}.`,
      created,
    };
  }

  const result = await submit(request, (o) => api.admin.createJudge({ name: String(form.get('name') ?? '') }, o));
  if (!result.ok) return { intent: 'judge' as const, ...result };
  return {
    intent: 'judge' as const,
    ok: true as const,
    message: `Judge "${result.data.judge.name}" registered.`,
    token: result.data.token,
  };
}

export const meta: Route.MetaFunction = () => [{ title: 'Administration' }];

type Judge = Awaited<ReturnType<typeof api.admin.listJudges>>[number];
type ActionData = Route.ComponentProps['actionData'];
type AdminUser = Awaited<ReturnType<typeof api.admin.listUsers>>['items'][number];

/** The IP restriction: one switch, saved as soon as it is flipped. */
function IpRestriction() {
  const { data: settings } = useQuery(orpc.admin.siteSettings.queryOptions());
  const navigation = useNavigation();
  const submit = useSubmit();
  // While saving, show where the switch is going.
  const saving = navigation.formData?.get('intent') === 'restriction' ? navigation.formData : null;
  const on = saving ? saving.get('ipRestriction') === 'on' : (settings?.ipRestriction ?? false);
  return (
    <Form method="post">
      <input type="hidden" name="intent" value="restriction" />
      <input type="hidden" name="ipRestriction" value={on ? 'off' : 'on'} />
      <Switch label="IP restriction" checked={on} onChange={(event) => submit(event.currentTarget.form)} />
      <noscript>
        <Button variant="secondary" size="sm">
          {on ? 'Turn off' : 'Turn on'}
        </Button>
      </noscript>
    </Form>
  );
}

/** Clears every rate-limit count, for the site owner only: a classroom locked out behind one address. */
function RateLimitsReset() {
  const { user: me } = useRoot();
  const pending = useNavigation().formData?.get('intent') === 'limits';
  if ((me?.level ?? 0) < UserLevel.ROOT) return null;
  return (
    <Form method="post">
      <input type="hidden" name="intent" value="limits" />
      <Button variant="secondary" size="sm" disabled={pending}>
        Clear all rate limits
      </Button>
    </Form>
  );
}

/** Bulk account creation from a file or pasted lines. */
function ImportUsers({ actionData }: { actionData: ActionData }) {
  const pending = useNavigation().formData?.get('intent') === 'import';
  const imported = actionData?.intent === 'import' ? actionData : null;
  return (
    <Card title="Import users">
      {/* A fresh, empty form after a successful import; a refused one keeps the lines to fix. */}
      <Form method="post" encType="multipart/form-data" key={imported?.ok ? `done-${imported.created}` : 'import'}>
        <Stack gap="sm">
          {imported && <Notice result={imported} />}
          {imported && !imported.ok && imported.problems.length > 0 && (
            <Callout tone="danger">
              <ul>
                {imported.problems.map((problem) => (
                  <li key={`${problem.line}-${problem.message}`}>
                    Line {problem.line}: {problem.message}
                  </li>
                ))}
              </ul>
            </Callout>
          )}
          <input type="hidden" name="intent" value="import" />
          <Field
            label="File"
            hint="CSV or text, one user per line: username, e-mail, password, allowed IP (optional, several separated by spaces).">
            <input type="file" name="file" accept=".csv,.txt,text/csv,text/plain" />
          </Field>
          <Field label="Or paste the lines">
            <textarea
              className={css.monoInput}
              name="users"
              rows={6}
              spellCheck={false}
              placeholder="ann, ann@example.com, k7#qP2x, 192.168.222.27"
              defaultValue={imported && !imported.ok ? imported.text : ''}
            />
          </Field>
          <div>
            <Button busy={pending}>Import</Button>
          </div>
        </Stack>
      </Form>
    </Card>
  );
}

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
    { id: 'name', header: 'Name', sortValue: (j) => j.name.toLowerCase(), cell: (j) => <strong>{j.name}</strong> },
    {
      id: 'status',
      header: 'Status',
      cell: (j) => {
        if (!j.enabled) return <Badge>Disabled</Badge>;
        // Decided by the API, on its own clock: the browser's may be off.
        return j.online ? <Badge tone="success">Online</Badge> : <Badge tone="warning">Offline</Badge>;
      },
    },
    {
      id: 'languages',
      header: 'Languages',
      cell: (j) => (j.languages.length > 0 ? j.languages.map(languageName).join(', ') : <Muted>not reported</Muted>),
    },
    {
      id: 'seen',
      header: 'Last seen',
      cell: (j) => <Muted>{j.lastSeenAt ? <Time value={j.lastSeenAt} /> : 'never'}</Muted>,
    },
    {
      id: 'actions',
      header: 'Actions',
      align: 'right',
      cell: (j) => (
        <Cluster justify="end">
          {/* Each row has the same buttons: their names say which judge they act on. */}
          <Button
            variant="secondary"
            size="sm"
            aria-label={`${j.enabled ? 'Disable' : 'Enable'} ${j.name}`}
            onClick={() => toggle.mutate({ id: j.id, enabled: !j.enabled })}>
            {j.enabled ? 'Disable' : 'Enable'}
          </Button>
          <Confirm
            trigger={
              <Button variant="danger" size="sm" aria-label={`Delete ${j.name}`}>
                Delete
              </Button>
            }
            title={`Delete judge "${j.name}"?`}
            confirmLabel="Delete judge"
            onConfirm={() => remove.mutate({ id: j.id })}>
            Its token stops working immediately. Submissions it is judging are handed to another judge.
          </Confirm>
        </Cluster>
      ),
    },
  ];
  const token = actionData && 'token' in actionData ? actionData.token : null;

  return (
    <Card flush title="Judge machines">
      <CardBody>
        <Stack gap="sm">
          {actionData?.intent === 'judge' && <Notice result={actionData} />}
          {failure && <Notice result={{ ok: false, error: failure.message }} />}
          {token && (
            <div className={`${css.notice} ${css.toneFill.primary}`}>
              <strong>Copy this token into the judge's config now — it will not be shown again.</strong>
              <div>
                <code className={css.preWrap}>{token}</code>
              </div>
            </div>
          )}
          <Form method="post">
            <Cluster align="end" gap="md">
              <Field label="New judge name">
                <input className={css.inputWidth.md} name="name" placeholder="e.g. judge-01" maxLength={64} required />
              </Field>
              <Button>Register judge</Button>
            </Cluster>
          </Form>
        </Stack>
      </CardBody>
      <DataTable
        caption="Judge machines"
        data={judges}
        columns={columns}
        rowKey={(j) => j.id}
        empty={<Empty>No judges registered. Submissions stay in the queue until a judge connects.</Empty>}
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
        header: 'Username',
        fixed: true,
        sortValue: (u) => u.username.toLowerCase(),
        cell: (u) => <UserLink user={u} />,
      },
      { id: 'email', header: 'E-mail', sortValue: (u) => u.email, cell: (u) => <Muted>{u.email}</Muted> },
      { id: 'nickname', header: 'Nickname', hidden: true, cell: (u) => u.nickname },
      {
        id: 'allowed',
        header: 'Allowed IPs',
        hidden: true,
        cell: (u) => (u.allowedNetworks.length > 0 ? u.allowedNetworks.join(' ') : <Muted>anywhere</Muted>),
      },
      {
        id: 'joined',
        header: 'Joined',
        sortValue: (u) => u.createdAt,
        cell: (u) => (
          <Muted>
            <Time value={u.createdAt} />
          </Muted>
        ),
      },
      {
        id: 'level',
        header: 'Level',
        sortValue: (u) => u.level,
        cell: (u) => {
          const editable = u.id !== me?.id && u.level < myLevel;
          if (!editable) return LEVELS.find((l) => l.level === u.level)?.label;
          return (
            <SelectBox
              size="sm"
              label={`Level of ${u.username}`}
              value={String(u.level)}
              options={LEVELS.filter((l) => l.level < myLevel).map(({ level, label }) => ({
                value: String(level),
                label,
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
        header: 'Account',
        align: 'right',
        cell: (u) =>
          u.id === me?.id || u.level < myLevel ? (
            <Link to={`/admin/users/${encodeURIComponent(u.username)}`} aria-label={`Edit ${u.username}`}>
              Edit
            </Link>
          ) : null,
      },
    ],
    [me?.id, myLevel, setLevel],
  );

  return (
    <Card flush title={`Users${list ? ` (${list.total})` : ''}`}>
      {setLevel.isError && (
        <CardBody>
          <Notice result={{ ok: false, error: setLevel.error.message }} />
        </CardBody>
      )}
      <DataTable
        caption="Users"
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
                  placeholder="Username or e-mail"
                  aria-label="Search users"
                />
              </Control>
              <Button variant="secondary">Search</Button>
            </Cluster>
          </Form>
        }
        empty={<Empty>No users match your search.</Empty>}
        footer={list && <Pager page={list.page} pageSize={list.pageSize} total={list.total} sizes />}
      />
    </Card>
  );
}

export default function Admin({ actionData }: Route.ComponentProps) {
  return (
    <>
      <PageHeader
        title="Administration"
        meta="When IP restriction is on, an account with allowed IP addresses can only be used from those addresses."
        actions={
          <>
            <RateLimitsReset />
            <IpRestriction />
          </>
        }
      />
      <Stack gap="lg">
        {actionData?.intent === 'restriction' && !actionData.ok && <Notice result={actionData} />}
        {actionData?.intent === 'limits' && <Notice result={actionData} />}
        <ImportUsers actionData={actionData} />
        <Judges actionData={actionData} />
        <Users />
      </Stack>
    </>
  );
}
