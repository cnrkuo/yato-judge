import { BoardForm } from '~/components/board-form';
import { api, load, submit } from '~/lib/api.server';
import { parseBoardForm } from '~/lib/board-form.server';
import { idParam } from '~/lib/params';
import { m } from '~/paraglide/messages';
import { ControlLink, Measure, PageHeader } from '~/ui';
import type { Route } from './+types/board-edit';

export async function loader({ request, params }: Route.LoaderArgs) {
  const board = await load(request, (o) => api.board.get({ id: idParam(params.id) }, o));
  if (!board.canManage) throw new Response(m.board_forbidden_edit(), { status: 403 });
  return {
    id: board.id,
    title: board.title,
    announce: board.announce,
    startAt: board.startAt,
    endAt: board.endAt,
    allowJoin: board.allowJoin,
    users: board.rows
      .map((row) => row.user.id)
      .sort((a, b) => a - b)
      .join(', '),
    problems: board.problems.map((p) => `${p.problemId}${p.note ? ` ${p.note}` : ''}`).join('\n'),
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const parsed = parseBoardForm(await request.formData());
  if (!parsed.ok) return parsed;
  const result = await submit(request, (o) => api.board.update({ id: idParam(params.id), ...parsed.value }, o));
  return { ...result, message: m.board_saved() };
}

export const meta: Route.MetaFunction = ({ loaderData }) => [
  { title: m.board_edit_title_with({ title: loaderData?.title ?? m.board_edit_fallback() }) },
];

export default function BoardEdit({ loaderData, actionData }: Route.ComponentProps) {
  return (
    <Measure size="page">
      <PageHeader
        title={m.board_edit_title()}
        actions={<ControlLink to={`/scoreboards/${loaderData.id}`}>{m.board_view()}</ControlLink>}
      />
      <BoardForm values={loaderData} submitLabel={m.board_save()} result={actionData} />
    </Measure>
  );
}
