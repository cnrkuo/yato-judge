import { ContestPhase, ContestProblemState, RegisterType, TeamState } from '@yato/contract';
import { Form, Link } from 'react-router';
import { Markdown } from '~/components/markdown';
import { api, load, submit } from '~/lib/api.server';
import { contestDetails } from '~/lib/details';
import { renderMarkdown } from '~/lib/markdown.server';
import { idParam } from '~/lib/params';
import { useRefreshAt } from '~/lib/revalidate';
import { rich } from '~/lib/rich';
import { formatDuration, formatNumber } from '~/lib/time';
import { m } from '~/paraglide/messages';
import {
  Badge,
  Button,
  ButtonLink,
  Callout,
  Card,
  Cluster,
  css,
  Details,
  Empty,
  Field,
  Muted,
  Notice,
  PageHeader,
  PhaseBadge,
  Split,
  Stack,
  Time,
  UserLink,
  useRoot,
} from '~/ui';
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

export const meta: Route.MetaFunction = ({ loaderData }) => [{ title: loaderData?.title ?? m.contest_word() }];

type Contest = Route.ComponentProps['loaderData'];

/** What the viewer's registration state means for them right now. */
function Registration({ contest, loggedIn }: { contest: Contest; loggedIn: boolean }) {
  switch (contest.myState) {
    case TeamState.PENDING:
      return <Callout>{m.contest_registration_pending()}</Callout>;
    case TeamState.REJECTED:
      return <Callout tone="danger">{m.contest_registration_rejected()}</Callout>;
    case TeamState.DROPPED:
      return <Callout tone="danger">{m.contest_disqualified()}</Callout>;
    case TeamState.NOT_REGISTERED:
      break;
    default: {
      const unofficial = contest.myState === TeamState.UNOFFICIAL;
      const preparing = contest.phase === ContestPhase.PREPARING;
      return (
        <Callout tone="success">
          {preparing
            ? unofficial
              ? m.contest_registered_unofficial_preparing()
              : m.contest_registered_preparing()
            : unofficial
              ? m.contest_registered_unofficial()
              : m.contest_registered()}
        </Callout>
      );
    }
  }
  if (contest.phase === ContestPhase.ENDED) return <Muted>{m.contest_ended()}</Muted>;
  if (contest.registerType === RegisterType.CLOSED) return <Muted>{m.contest_invitation()}</Muted>;
  if (!loggedIn) {
    return (
      <Muted>
        {rich((inputs) => m.contest_login_to_register(inputs), {
          login: <Link to={`/login?next=/contests/${contest.id}`}>{m.nav_login()}</Link>,
        })}
      </Muted>
    );
  }
  return (
    <Form method="post">
      <Cluster align="end" gap="md">
        {contest.registerType === RegisterType.PASSWORD && (
          <Field label={m.contest_password()}>
            <input className={css.inputWidth.md} name="password" type="password" autoComplete="off" required />
          </Field>
        )}
        <Button>{m.contest_register()}</Button>
        {contest.registerType === RegisterType.PERMIT_REQUIRED && <Muted small>{m.contest_needs_approval()}</Muted>}
      </Cluster>
    </Form>
  );
}

/** The contest's problems; titles open them inside the contest. */
const problemColumns = (contestId: number): Column<Contest['problems'][number]>[] => [
  {
    id: 'tag',
    header: '#',
    // Managers see every variant of a slot; participants only their own.
    cell: (p) => (
      <span className={css.nowrap}>
        <strong>{p.tag}</strong>
        {p.variants > 1 && (
          <Muted small>
            {' '}
            {m.contest_variant({ variant: formatNumber(p.variant), variants: formatNumber(p.variants) })}
          </Muted>
        )}
      </span>
    ),
  },
  {
    id: 'title',
    header: () => m.ui_title(),
    // Once the contest has ended, a hidden problem is closed to participants.
    cell: (p) =>
      p.canOpen ? (
        <Link to={`/problems/${p.problemId}?contest=${contestId}`}>{p.title}</Link>
      ) : (
        <span>
          {p.title} <Muted small>{m.contest_no_longer_available()}</Muted>
        </span>
      ),
  },
  {
    id: 'state',
    header: () => m.contests_status(),
    align: 'right',
    kind: 'text',
    cell: (p) =>
      p.state === ContestProblemState.READONLY ? (
        <Badge>{m.contest_submissions_closed()}</Badge>
      ) : p.state === ContestProblemState.HIDDEN ? (
        <Badge>{m.contest_hidden_from_participants()}</Badge>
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
              <Time value={contest.startAt} precision="minute" /> → <Time value={contest.endAt} precision="minute" />{' '}
              <span className={css.nowrap}>
                ({formatDuration((Date.parse(contest.endAt) - Date.parse(contest.startAt)) / 1000)})
              </span>
            </span>
          </Cluster>
        }
        actions={
          <>
            {boardVisible && <ButtonLink to="scoreboard">{m.nav_scoreboard()}</ButtonLink>}
            {user && contest.canEnter && (
              <ButtonLink to={`/submissions?contest=${contest.id}&user=${encodeURIComponent(user.username)}`}>
                {m.nav_my_submissions()}
              </ButtonLink>
            )}
            {contest.canManage && <ButtonLink to="edit">{m.contest_edit()}</ButtonLink>}
          </>
        }
      />

      <Split>
        <Stack gap="lg">
          <Stack gap="sm">
            <Notice result={actionData} />
            <Registration contest={contest} loggedIn={user !== null} />
          </Stack>

          {contest.canEnter && (
            <Card flush title={m.contest_problems_card()}>
              <DataTable
                data={contest.problems}
                columns={problemColumns(contest.id)}
                rowKey={(p) => p.problemId}
                empty={<Empty>{m.contest_no_problems()}</Empty>}
              />
            </Card>
          )}

          {contest.description && (
            <Card>
              <Markdown html={contest.description} />
            </Card>
          )}
        </Stack>
        <Card title={m.contest_details_card()}>
          <Details
            items={[...contestDetails(contest), [m.contest_organizer(), <UserLink key="owner" user={contest.owner} />]]}
          />
        </Card>
      </Split>
    </>
  );
}
