import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { INTRODUCTION_MAX_LENGTH, LOCALES, type Locale, SEARCH_MAX_LENGTH, UserLevel } from '@yato/contract';
import { useMemo, useRef, useState } from 'react';
import { Form, useNavigation, useSearchParams, useSubmit } from 'react-router';
import { api, prefetch, submit } from '~/lib/api.server';
import { checkImport, parseImport } from '~/lib/import-users';
import { LOCALE_NAMES } from '~/lib/locale';
import { orpc } from '~/lib/orpc';
import { paging, textParam } from '~/lib/params';
import { unlessOnlySearchChanged } from '~/lib/revalidate';
import { formatNumber } from '~/lib/time';
import { m } from '~/paraglide/messages';
import {
  Badge,
  Button,
  ButtonLink,
  Callout,
  Card,
  CardBody,
  Cluster,
  Control,
  css,
  Empty,
  Field,
  Fieldset,
  FormFooter,
  Muted,
  Notice,
  PageHeader,
  SettingRow,
  SettingsList,
  Stack,
  Switch,
  Time,
  UserLink,
  useRoot,
} from '~/ui';
import { languageName, MarkdownInput } from '~/ui/code';
import { type Column, DataTable, Pager } from '~/ui/data-table';
import { Confirm } from '~/ui/overlays/confirm';
import { SelectBox } from '~/ui/overlays/select';
import type { Route } from './+types/admin';

const LEVELS: { level: UserLevel; label: () => string }[] = [
  { level: UserLevel.BANNED, label: () => m.admin_level_banned() },
  { level: UserLevel.UNVERIFIED, label: () => m.admin_level_unverified() },
  { level: UserLevel.USER, label: () => m.admin_level_user() },
  { level: UserLevel.ADMIN, label: () => m.admin_level_admin() },
  { level: UserLevel.ROOT, label: () => m.admin_level_owner() },
];

const levelOf = (value: string) => LEVELS.find((l) => String(l.level) === value)?.level;

function usersInput(params: URLSearchParams) {
  return { ...paging(params), search: textParam(params, 'q', SEARCH_MAX_LENGTH) };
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

  if (intent === 'introduction') {
    const result = await submit(request, (o) =>
      api.admin.updateSiteSettings(
        {
          introductions: {
            en: String(form.get('introduction-en') ?? '').trim(),
            'zh-TW': String(form.get('introduction-zh-TW') ?? '').trim(),
          },
        },
        o,
      ),
    );
    return { intent: 'introduction' as const, ...result, message: m.admin_introduction_saved() };
  }

  if (intent === 'restriction') {
    const on = form.get('ipRestriction') === 'on';
    const result = await submit(request, (o) => api.admin.updateSiteSettings({ ipRestriction: on }, o));
    return { intent: 'restriction' as const, ...result };
  }

  if (intent === 'limits') {
    const result = await submit(request, (o) => api.admin.resetAllRateLimits(undefined, o));
    return { intent: 'limits' as const, ...result, message: m.admin_limits_cleared() };
  }

  if (intent === 'import') {
    // A chosen file is used instead of the pasted text.
    const file = form.get('file');
    if (file instanceof File && file.size > IMPORT_FILE_MAX_BYTES) {
      return {
        intent: 'import' as const,
        ok: false as const,
        error: m.admin_file_too_large({ limit: formatNumber(Math.round(IMPORT_FILE_MAX_BYTES / 1024)) }),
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
    if (problems.length > 0) return refuse(m.admin_nothing_imported(), problems);
    if (parsed.users.length === 0) return refuse(m.admin_choose_lines());
    if (parsed.users.length > IMPORT_MAX) return refuse(m.admin_import_max({ count: formatNumber(IMPORT_MAX) }));
    const result = await submit(request, (o) =>
      api.admin.importUsers({ users: parsed.users.map(({ line: _, ...user }) => user) }, o),
    );
    if (!result.ok) return refuse(result.error);
    if (result.data.errors.length > 0) {
      const byLine = result.data.errors.map(({ index, message }) => ({
        line: parsed.users[index]?.line ?? 0,
        message: message.charAt(0).toLowerCase() + message.slice(1),
      }));
      return refuse(m.admin_nothing_imported(), byLine);
    }
    const created = result.data.created;
    return {
      intent: 'import' as const,
      ok: true as const,
      message: m.admin_created({ count: formatNumber(created) }),
      created,
    };
  }

  const result = await submit(request, (o) => api.admin.createJudge({ name: String(form.get('name') ?? '') }, o));
  if (!result.ok) return { intent: 'judge' as const, ...result };
  return {
    intent: 'judge' as const,
    ok: true as const,
    message: m.admin_judge_registered({ name: result.data.judge.name }),
    token: result.data.token,
  };
}

export const meta: Route.MetaFunction = () => [{ title: m.admin_title() }];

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
      <Switch
        // The state is already announced by the switch; the text is for the eye, so the name stays "IP restriction".
        label={<span aria-hidden="true">{on ? m.admin_switch_on() : m.admin_switch_off()}</span>}
        aria-label={m.admin_ip_restriction()}
        checked={on}
        onChange={(event) => submit(event.currentTarget.form)}
      />
      <noscript>
        <Button variant="secondary" size="sm">
          {on ? m.admin_turn_off() : m.admin_turn_on()}
        </Button>
      </noscript>
    </Form>
  );
}

/** Clears every rate-limit count, for the site owner only: a classroom locked out behind one address. */
function RateLimitsReset() {
  const pending = useNavigation().formData?.get('intent') === 'limits';
  return (
    <Form method="post">
      <input type="hidden" name="intent" value="limits" />
      <Button variant="secondary" disabled={pending}>
        {m.admin_clear_all_limits()}
      </Button>
    </Form>
  );
}

/** The site-wide switches, one row each. */
function SiteSettings() {
  const { user: me } = useRoot();
  const owner = (me?.level ?? 0) >= UserLevel.ROOT;
  return (
    <Card flush title={m.admin_site_settings_card()}>
      <SettingsList>
        <SettingRow
          title={m.admin_ip_restriction()}
          description={m.admin_ip_restriction_hint()}
          control={<IpRestriction />}
        />
        {owner && (
          <SettingRow
            title={m.admin_rate_limits()}
            description={m.admin_rate_limits_hint()}
            control={<RateLimitsReset />}
          />
        )}
      </SettingsList>
    </Card>
  );
}

function IntroductionSettings({ actionData }: { actionData: ActionData }) {
  const { data: settings } = useQuery(orpc.admin.siteSettings.queryOptions());
  const navigation = useNavigation();
  const [locale, setLocale] = useState<Locale>('en');
  const form = useRef<HTMLFormElement>(null);
  const drafts = useRef<Record<Locale, string> | null>(null);
  if (settings && drafts.current === null) {
    drafts.current = { en: settings.introductions.en ?? '', 'zh-TW': settings.introductions['zh-TW'] ?? '' };
  }
  const saved = drafts.current;
  if (!saved) return null;

  // Monaco updates its textarea without a React change event. Copy that text
  // on locale switches and before the browser constructs the submitted data.
  const sync = () => {
    const element = form.current;
    if (!element) return;
    saved[locale] = String(new FormData(element).get(`editor-${locale}`) ?? '');
    for (const each of LOCALES) {
      const field = element.elements.namedItem(`introduction-${each}`);
      if (field instanceof HTMLInputElement) field.value = saved[each];
    }
  };

  return (
    <Card title={m.admin_introduction()}>
      <Form ref={form} method="post" onSubmit={sync}>
        <Stack>
          <input type="hidden" name="intent" value="introduction" />
          {LOCALES.map((each) => (
            <input key={each} type="hidden" name={`introduction-${each}`} defaultValue={saved[each]} readOnly />
          ))}
          {actionData?.intent === 'introduction' && <Notice result={actionData} />}
          <Field label={m.admin_introduction_language()}>
            <select
              value={locale}
              onChange={(event) => {
                sync();
                setLocale(event.currentTarget.value as Locale);
              }}>
              {LOCALES.map((each) => (
                <option key={each} value={each}>
                  {LOCALE_NAMES[each]}
                </option>
              ))}
            </select>
          </Field>
          <Fieldset label={m.admin_introduction()} hint={m.admin_introduction_hint()}>
            <MarkdownInput
              key={locale}
              name={`editor-${locale}`}
              label={m.admin_introduction()}
              rows={10}
              defaultValue={saved[locale]}
              maxLength={INTRODUCTION_MAX_LENGTH}
            />
          </Fieldset>
          <FormFooter>
            <Button variant="secondary" busy={navigation.formData?.get('intent') === 'introduction'}>
              {m.admin_save_introduction()}
            </Button>
          </FormFooter>
        </Stack>
      </Form>
    </Card>
  );
}

/** Bulk account creation from a file or pasted lines. */
function ImportUsers({ actionData }: { actionData: ActionData }) {
  const pending = useNavigation().formData?.get('intent') === 'import';
  const imported = actionData?.intent === 'import' ? actionData : null;
  return (
    <Card title={m.admin_import_card()}>
      {/* A fresh, empty form after a successful import; a refused one keeps the lines to fix. */}
      <Form method="post" encType="multipart/form-data" key={imported?.ok ? `done-${imported.created}` : 'import'}>
        <Stack gap="sm">
          {imported && <Notice result={imported} />}
          {imported && !imported.ok && imported.problems.length > 0 && (
            <Callout tone="danger">
              <ul>
                {imported.problems.map((problem) => (
                  <li key={`${problem.line}-${problem.message}`}>
                    {m.admin_line_problem({ line: formatNumber(problem.line), message: problem.message })}
                  </li>
                ))}
              </ul>
            </Callout>
          )}
          <input type="hidden" name="intent" value="import" />
          <Field label={m.admin_file()} hint={m.admin_file_hint()}>
            <input type="file" name="file" accept=".csv,.txt,text/csv,text/plain" />
          </Field>
          <Field label={m.admin_or_paste()}>
            <textarea
              className={css.monoInput}
              name="users"
              rows={6}
              spellCheck={false}
              placeholder={m.admin_paste_placeholder()}
              defaultValue={imported && !imported.ok ? imported.text : ''}
            />
          </Field>
          <div>
            <Button busy={pending}>{m.admin_import()}</Button>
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
    {
      id: 'name',
      header: () => m.admin_column_name(),
      sortValue: (j) => j.name.toLowerCase(),
      cell: (j) => <strong>{j.name}</strong>,
    },
    {
      id: 'status',
      header: () => m.admin_column_status(),
      cell: (j) => {
        if (!j.enabled) return <Badge>{m.admin_disabled()}</Badge>;
        // Decided by the API, on its own clock: the browser's may be off.
        return j.online ? (
          <Badge tone="success">{m.admin_online()}</Badge>
        ) : (
          <Badge tone="warning">{m.admin_offline()}</Badge>
        );
      },
    },
    {
      id: 'languages',
      header: () => m.admin_column_languages(),
      cell: (j) =>
        j.languages.length > 0 ? j.languages.map(languageName).join(', ') : <Muted>{m.admin_not_reported()}</Muted>,
    },
    {
      id: 'seen',
      header: () => m.admin_column_last_seen(),
      kind: 'numeric',
      cell: (j) => <Muted>{j.lastSeenAt ? <Time value={j.lastSeenAt} /> : m.admin_never()}</Muted>,
    },
    {
      id: 'actions',
      header: () => m.admin_column_actions(),
      align: 'right',
      kind: 'text',
      cell: (j) => (
        <Cluster justify="end">
          {/* Each row has the same buttons: their names say which judge they act on. */}
          <Button
            variant="secondary"
            size="sm"
            aria-label={j.enabled ? m.admin_disable_judge({ name: j.name }) : m.admin_enable_judge({ name: j.name })}
            onClick={() => toggle.mutate({ id: j.id, enabled: !j.enabled })}>
            {j.enabled ? m.admin_disable() : m.admin_enable()}
          </Button>
          <Confirm
            trigger={
              <Button variant="danger" size="sm" aria-label={m.admin_delete_judge_named({ name: j.name })}>
                {m.problem_delete()}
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
    <Card flush title={m.admin_judges_card()}>
      <CardBody>
        <Stack gap="sm">
          {actionData?.intent === 'judge' && <Notice result={actionData} />}
          {failure && <Notice result={{ ok: false, error: failure.message }} />}
          {token && (
            <div className={`${css.notice} ${css.toneFill.neutral}`}>
              <strong>{m.admin_token_warning()}</strong>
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
                  placeholder={m.admin_judge_placeholder()}
                  maxLength={64}
                  required
                />
              </Field>
              <Button variant="secondary">{m.admin_register_judge()}</Button>
            </Cluster>
          </Form>
        </Stack>
      </CardBody>
      <DataTable
        caption={m.admin_judges_caption()}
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
      { id: 'id', header: '#', fixed: true, kind: 'id', sortValue: (u) => u.id, cell: (u) => u.id },
      {
        id: 'username',
        header: () => m.admin_column_username(),
        fixed: true,
        sortValue: (u) => u.username.toLowerCase(),
        cell: (u) => <UserLink user={u} />,
      },
      {
        id: 'email',
        header: () => m.admin_column_email(),
        sortValue: (u) => u.email,
        cell: (u) => <Muted>{u.email}</Muted>,
      },
      { id: 'nickname', header: () => m.admin_column_nickname(), hidden: true, cell: (u) => u.nickname },
      {
        id: 'allowed',
        header: () => m.admin_column_allowed_ips(),
        hidden: true,
        cell: (u) => (u.allowedNetworks.length > 0 ? u.allowedNetworks.join(' ') : <Muted>{m.admin_anywhere()}</Muted>),
      },
      {
        id: 'joined',
        header: () => m.admin_column_joined(),
        kind: 'numeric',
        sortValue: (u) => u.createdAt,
        cell: (u) => (
          <Muted>
            <Time value={u.createdAt} />
          </Muted>
        ),
      },
      {
        id: 'level',
        header: () => m.admin_column_level(),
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
        header: () => m.admin_column_account(),
        align: 'right',
        kind: 'text',
        cell: (u) =>
          u.id === me?.id || u.level < myLevel ? (
            <ButtonLink
              size="sm"
              to={`/admin/users/${encodeURIComponent(u.username)}`}
              aria-label={m.admin_edit_user({ username: u.username })}>
              {m.admin_edit()}
            </ButtonLink>
          ) : null,
      },
    ],
    [me?.id, myLevel, setLevel],
  );

  return (
    <Card flush title={list ? m.admin_users_card_count({ count: formatNumber(list.total) }) : m.admin_users_card()}>
      {setLevel.isError && (
        <CardBody>
          <Notice result={{ ok: false, error: setLevel.error.message }} />
        </CardBody>
      )}
      <DataTable
        caption={m.admin_users_caption()}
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
                  maxLength={SEARCH_MAX_LENGTH}
                  defaultValue={input.search ?? ''}
                  placeholder={m.admin_search_placeholder()}
                  aria-label={m.admin_search_label()}
                />
              </Control>
              <Button variant="secondary">{m.admin_search()}</Button>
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
        {actionData?.intent === 'restriction' && !actionData.ok && <Notice result={actionData} />}
        {actionData?.intent === 'limits' && <Notice result={actionData} />}
        <SiteSettings />
        <IntroductionSettings actionData={actionData} />
        <Judges actionData={actionData} />
        <Users />
        <ImportUsers actionData={actionData} />
      </Stack>
    </>
  );
}
