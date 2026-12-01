import { ContestPhase, ContestProblemState, ContestStyle, RegisterType, TeamState } from '@yato/contract';
import { Form, Link } from 'react-router';
import { Markdown } from '~/components/markdown';
import { api, load, submit } from '~/lib/api.server';
import { renderMarkdown } from '~/lib/markdown.server';
import { idParam } from '~/lib/params';
import { useRefreshAt } from '~/lib/revalidate';
import { formatDuration, formatSeconds } from '~/lib/time';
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
    message: result.data.state === TeamState.PENDING ? 'Registered — waiting for approval.' : 'You are registered.',
  };
}

export const meta: Route.MetaFunction = ({ loaderData }) => [{ title: loaderData?.title ?? 'Contest' }];

type Contest = Route.ComponentProps['loaderData'];

/** What the viewer's registration state means for them right now. */
function Registration({ contest, loggedIn }: { contest: Contest; loggedIn: boolean }) {
  switch (contest.myState) {
    case TeamState.PENDING:
      return <Callout>Your registration is waiting for approval by an administrator.</Callout>;
    case TeamState.REJECTED:
      return <Callout tone="danger">Your registration was rejected.</Callout>;
    case TeamState.DROPPED:
      return <Callout tone="danger">You have been disqualified from this contest.</Callout>;
    case TeamState.NOT_REGISTERED:
      break;
    default:
      return (
        <Callout tone="success">
          You are registered{contest.myState === TeamState.UNOFFICIAL ? ' as an unofficial participant' : ''}.
          {contest.phase === ContestPhase.PREPARING && ' The problems appear here when the contest starts.'}
        </Callout>
      );
  }
  if (contest.phase === ContestPhase.ENDED) return <Muted>This contest has ended.</Muted>;
  if (contest.registerType === RegisterType.CLOSED) return <Muted>Registration is by invitation only.</Muted>;
  if (!loggedIn) {
    return (
      <Muted>
        <Link to={`/login?next=/contests/${contest.id}`}>Log in</Link> to register for this contest.
      </Muted>
    );
  }
  return (
    <Form method="post">
      <Cluster align="end" gap="md">
        {contest.registerType === RegisterType.PASSWORD && (
          <Field label="Contest password">
            <input className={css.inputWidth.md} name="password" type="password" autoComplete="off" required />
          </Field>
        )}
        <Button>Register</Button>
        {contest.registerType === RegisterType.PERMIT_REQUIRED && (
          <Muted small>An administrator has to approve your registration.</Muted>
        )}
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
            · {p.variant} of {p.variants}
          </Muted>
        )}
      </span>
    ),
  },
  {
    id: 'title',
    header: 'Title',
    cell: (p) => <Link to={`/problems/${p.problemId}?contest=${contestId}`}>{p.title}</Link>,
  },
  {
    id: 'state',
    header: 'Status',
    align: 'right',
    cell: (p) =>
      p.state === ContestProblemState.READONLY ? (
        <Badge>submissions closed</Badge>
      ) : p.state === ContestProblemState.HIDDEN ? (
        <Badge>hidden from participants</Badge>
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
            <span>{contest.style === ContestStyle.IOI ? 'IOI rules' : 'ICPC rules'}</span>
            {contest.languages.length > 0 && <span>{contest.languages.map(languageName).join(', ')} only</span>}
            <span>
              {contest.submitCooldownSec > 0
                ? `${formatSeconds(contest.submitCooldownSec)} between submissions`
                : 'No wait between submissions'}
            </span>
            <span>
              {contest.participants} participant{contest.participants === 1 ? '' : 's'}
            </span>
            {contest.lab && <span>Only from the computer lab while it runs</span>}
            <span>
              by <UserLink user={contest.owner} />
            </span>
          </Cluster>
        }
        actions={
          <>
            {boardVisible && <ButtonLink to="scoreboard">Scoreboard</ButtonLink>}
            {user && contest.canEnter && (
              <ButtonLink to={`/submissions?contest=${contest.id}&user=${user.id}`}>My submissions</ButtonLink>
            )}
            {contest.canManage && contest.lab && <ButtonLink to="seats">Seat map</ButtonLink>}
            {contest.canManage && <ButtonLink to="edit">Edit</ButtonLink>}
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
          <Card flush title="Problems">
            <DataTable
              data={contest.problems}
              columns={problemColumns(contest.id)}
              rowKey={(p) => p.problemId}
              empty={<Empty>This contest has no problems yet.</Empty>}
            />
          </Card>
        )}
      </Stack>
    </>
  );
}
