import { ContestPhase, ContestProblemState, ContestStyle, RegisterType, TeamState } from '@yato/contract';
import { Form, Link } from 'react-router';
import { Markdown } from '~/components/markdown';
import { api, load, submit } from '~/lib/api.server';
import { renderMarkdown } from '~/lib/markdown.server';
import { idParam } from '~/lib/params';
import { useRefreshAt } from '~/lib/revalidate';
import { rich } from '~/lib/rich';
import { formatDuration, formatSeconds } from '~/lib/time';
import { m } from '~/paraglide/messages';
import {
  Badge,
  Button,
  ButtonLink,
  Callout,
  Card,
  Cluster,
  css,
  Empty,
  Field,
  Muted,
  Notice,
  PageHeader,
  PhaseBadge,
  Stack,
  Time,
  UserLink,
  useRoot,
} from '~/ui';
import { languageName } from '~/ui/code';
import { type Column, DataTable } from '~/ui/data-table';
import type { Route } from './+types/contest';

export async function loader({ request, params }: Route.LoaderArgs) {
  const contest = await load(request, (o) => api.contest.get({ id: idParam(params.id) }, o));
  return { ...contest, description: await renderMarkdown(contest.description) };
}

export async function action({ request, params }: Route.ActionArgs) {
  const form = await request.formData();
  const password = form.get('password');
  const result = await submit(request, (o) =>
    api.contest.register({ id: idParam(params.id), password: typeof password === 'string' ? password : undefined }, o),
  );
  if (!result.ok) return result;
  return {
    ok: true as const,
    message: result.data.state === TeamState.PENDING ? m.contest_registered_pending() : m.contest_registered(),
  };
}

export const meta: Route.MetaFunction = ({ loaderData }) => [{ title: loaderData?.title ?? m.contest_meta_fallback() }];

type Contest = Route.ComponentProps['loaderData'];

/** What the viewer's registration state means for them right now. */
function Registration({ contest, loggedIn }: { contest: Contest; loggedIn: boolean }) {
  switch (contest.myState) {
    case TeamState.PENDING:
      return <Callout>{m.contest_pending()}</Callout>;
    case TeamState.REJECTED:
      return <Callout tone="danger">{m.contest_rejected()}</Callout>;
    case TeamState.DROPPED:
      return <Callout tone="danger">{m.contest_dropped()}</Callout>;
    case TeamState.NOT_REGISTERED:
      break;
    default:
      return (
        <Callout tone="success">
          {contest.myState === TeamState.UNOFFICIAL ? m.contest_registered_unofficial() : m.contest_registered()}
          {contest.phase === ContestPhase.PREPARING && ` ${m.contest_problems_appear()}`}
        </Callout>
      );
  }
  if (contest.phase === ContestPhase.ENDED) return <Muted>{m.contest_ended()}</Muted>;
  if (contest.registerType === RegisterType.CLOSED) return <Muted>{m.contest_invitation_only()}</Muted>;
  if (!loggedIn) {
    return (
      <Muted>
        {rich(m.contest_log_in_to_register, {
          login: <Link to={`/login?next=/contests/${contest.id}`}>{m.nav_log_in()}</Link>,
        })}
      </Muted>
    );
  }
  return (
    <Form method="post">
      <Cluster align="end" gap="md">
        {contest.registerType === RegisterType.PASSWORD && (
          <Field label={m.contest_form_password()}>
            <input className={css.inputWidth.md} name="password" type="password" autoComplete="off" required />
          </Field>
        )}
        <Button>{m.contest_register()}</Button>
        {contest.registerType === RegisterType.PERMIT_REQUIRED && <Muted small>{m.contest_permit_note()}</Muted>}
      </Cluster>
    </Form>
  );
}

/** The contest's problems; titles open them inside the contest. */
const problemColumns = (contestId: number): Column<Contest['problems'][number]>[] => [
  { id: 'tag', header: '#', cell: (p) => <strong>{p.tag}</strong> },
  {
    id: 'title',
    header: m.column_title,
    cell: (p) => <Link to={`/problems/${p.problemId}?contest=${contestId}`}>{p.title}</Link>,
  },
  {
    id: 'state',
    header: m.column_status,
    align: 'right',
    cell: (p) =>
      p.state === ContestProblemState.READONLY ? (
        <Badge>{m.contest_problem_readonly()}</Badge>
      ) : p.state === ContestProblemState.HIDDEN ? (
        <Badge>{m.contest_problem_hidden()}</Badge>
      ) : null,
  },
];

export default function Contest({ loaderData: contest, actionData }: Route.ComponentProps) {
  // Show the new phase when the contest starts or ends, without a manual reload.
  useRefreshAt(
    contest.phase === ContestPhase.PREPARING
      ? contest.startAt
      : contest.phase === ContestPhase.RUNNING
        ? contest.endAt
        : null,
  );
  const { user } = useRoot();
  const boardVisible = contest.canManage || contest.phase !== ContestPhase.PREPARING;
  return (
    <>
      <PageHeader
        title={contest.title}
        meta={
          <Cluster>
            <PhaseBadge phase={contest.phase} />
            <span>
              <Time value={contest.startAt} /> → <Time value={contest.endAt} /> (
              {formatDuration((Date.parse(contest.endAt) - Date.parse(contest.startAt)) / 1000)})
            </span>
            <span>{contest.style === ContestStyle.IOI ? m.contest_rules_ioi() : m.contest_rules_icpc()}</span>
            {contest.languages.length > 0 && (
              <span>{m.contest_languages_only({ languages: contest.languages.map(languageName).join(', ') })}</span>
            )}
            <span>
              {contest.submitCooldownSec > 0
                ? m.contest_cooldown({ wait: formatSeconds(contest.submitCooldownSec) })
                : m.contest_no_cooldown()}
            </span>
            <span>{m.contest_participants_count({ count: contest.participants })}</span>
            <span>{rich(m.common_by, { owner: <UserLink user={contest.owner} /> })}</span>
          </Cluster>
        }
        actions={
          <>
            {boardVisible && <ButtonLink to="scoreboard">{m.common_scoreboard()}</ButtonLink>}
            {user && contest.canEnter && (
              <ButtonLink to={`/submissions?contest=${contest.id}&user=${user.id}`}>
                {m.contest_nav_my_submissions()}
              </ButtonLink>
            )}
            {contest.canManage && <ButtonLink to="edit">{m.common_edit()}</ButtonLink>}
          </>
        }
      />

      <Stack gap="lg">
        <Stack gap="sm">
          <Notice result={actionData} />
          <Registration contest={contest} loggedIn={user !== null} />
        </Stack>

        {contest.description && (
          <Card>
            <Markdown html={contest.description} />
          </Card>
        )}

        {contest.canEnter && (
          <Card flush title={m.nav_problems()}>
            <DataTable
              data={contest.problems}
              columns={problemColumns(contest.id)}
              rowKey={(p) => p.problemId}
              empty={<Empty>{m.contest_no_problems()}</Empty>}
            />
          </Card>
        )}
      </Stack>
    </>
  );
}
