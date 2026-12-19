import { TeamState } from '@yato/contract';
import { Form } from 'react-router';
import { ContestForm } from '~/components/contest-form';
import { api, load, submit } from '~/lib/api.server';
import { parseContestForm, stateWord } from '~/lib/contest-form.server';
import { idParam } from '~/lib/params';
import { m } from '~/paraglide/messages';
import {
  Button,
  Card,
  CardBody,
  Cluster,
  ControlLink,
  css,
  Empty,
  Field,
  Measure,
  Muted,
  Notice,
  PageHeader,
  Stack,
  Time,
  UserLink,
} from '~/ui';
import { type Column, DataTable } from '~/ui/data-table';
import type { Route } from './+types/contest-edit';

const TEAM_STATES: [TeamState, () => string][] = [
  [TeamState.PENDING, () => m.contest_state_pending()],
  [TeamState.ACCEPTED, () => m.contest_state_accepted()],
  [TeamState.UNOFFICIAL, () => m.contest_state_unofficial()],
  [TeamState.HIDDEN, () => m.contest_state_hidden()],
  [TeamState.REJECTED, () => m.contest_state_rejected()],
  [TeamState.DROPPED, () => m.contest_state_dropped()],
];

export async function loader({ request, params }: Route.LoaderArgs) {
  const id = idParam(params.id);
  const [settings, participants] = await Promise.all([
    load(request, (o) => api.contest.settings({ id }, o)),
    load(request, (o) => api.contest.participants({ id }, o)),
  ]);
  const problems = settings.problems
    .map((p) => `${p.tag} ${p.problemId}${stateWord(p.state) === 'normal' ? '' : ` ${stateWord(p.state)}`}`)
    .join('\n');
  return { settings: { ...settings, problems }, participants };
}

export async function action({ request, params }: Route.ActionArgs) {
  const id = idParam(params.id);
  const form = await request.formData();

  if (form.get('intent') === 'participant') {
    const state = TEAM_STATES.find(([value]) => String(value) === form.get('state'))?.[0] ?? TeamState.PENDING;
    const username = String(form.get('username') ?? '').trim();
    const result = await submit(request, (o) => api.contest.setParticipant({ id, username, state }, o));
    return { intent: 'participant', ...result, message: m.contest_participants_updated() };
  }

  const parsed = parseContestForm(form);
  if (!parsed.ok) return { intent: 'settings', ...parsed };
  const result = await submit(request, (o) => api.contest.update({ id, ...parsed.value }, o));
  return { intent: 'settings', ...result, message: m.contest_saved() };
}

export const meta: Route.MetaFunction = ({ loaderData }) => [
  { title: m.board_edit_title_with({ title: loaderData?.settings.title ?? m.contest_word() }) },
];

type Participant = Route.ComponentProps['loaderData']['participants'][number];

const participantColumns: Column<Participant>[] = [
  {
    id: 'user',
    header: () => m.contest_column_user(),
    sortValue: (p) => p.user.username.toLowerCase(),
    cell: (p) => (
      <Cluster>
        <UserLink user={p.user} /> <Muted small>#{p.user.id}</Muted>
      </Cluster>
    ),
  },
  {
    id: 'registered',
    header: () => m.contest_column_registered(),
    sortValue: (p) => p.registeredAt,
    cell: (p) => (
      <Muted>
        <Time value={p.registeredAt} />
      </Muted>
    ),
  },
  {
    id: 'state',
    header: () => m.contest_column_state(),
    sortValue: (p) => p.state,
    // A native form per row: changing a participant works without JavaScript.
    cell: (p) => (
      <Form method="post">
        <Cluster>
          <input type="hidden" name="intent" value="participant" />
          <input type="hidden" name="username" value={p.user.username} />
          <select
            className={`${css.select} ${css.selectSm} ${css.inputWidth.auto}`}
            name="state"
            defaultValue={p.state}
            aria-label={m.contest_state_of({ username: p.user.username })}>
            {TEAM_STATES.map(([value, label]) => (
              <option key={value} value={value}>
                {label()}
              </option>
            ))}
          </select>
          <Button variant="secondary" size="sm" aria-label={m.contest_save_state_of({ username: p.user.username })}>
            {m.contest_save_state()}
          </Button>
        </Cluster>
      </Form>
    ),
  },
];

export default function ContestEdit({ loaderData, actionData }: Route.ComponentProps) {
  const { settings, participants } = loaderData;
  return (
    <Measure size="page">
      <PageHeader
        title={m.contest_edit_title()}
        actions={<ControlLink to={`/contests/${settings.id}`}>{m.contest_view()}</ControlLink>}
      />
      <Stack gap="lg">
        <ContestForm
          values={settings}
          submitLabel={m.contest_save()}
          result={actionData?.intent === 'settings' ? actionData : null}
        />

        <Card flush title={m.contest_participants_card({ count: String(participants.length) })}>
          <CardBody>
            <Stack gap="sm">
              {actionData?.intent === 'participant' && <Notice result={actionData} />}
              <Form method="post">
                <Cluster align="end" gap="md">
                  <input type="hidden" name="intent" value="participant" />
                  <input type="hidden" name="state" value={TeamState.ACCEPTED} />
                  <Field label={m.contest_add_user()}>
                    <input className={css.inputWidth.sm} name="username" maxLength={30} required />
                  </Field>
                  <Button variant="secondary">{m.contest_add_accepted()}</Button>
                </Cluster>
              </Form>
            </Stack>
          </CardBody>
          <DataTable
            data={participants}
            columns={participantColumns}
            rowKey={(p) => p.user.id}
            empty={<Empty>{m.contest_no_registrants()}</Empty>}
          />
        </Card>
      </Stack>
    </Measure>
  );
}
