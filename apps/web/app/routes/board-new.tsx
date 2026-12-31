import { UserLevel } from '@yato/contract';
import { redirect } from 'react-router';
import { BoardForm } from '~/components/board-form';
import { api, load, submit } from '~/lib/api.server';
import { parseBoardForm } from '~/lib/board-form.server';
import { defaultBoardWindow } from '~/lib/local-time';
import { SITE_TIMEZONE } from '~/lib/site.server';
import { m } from '~/paraglide/messages';
import { Measure, PageHeader } from '~/ui';
import type { Route } from './+types/board-new';

export async function loader({ request }: Route.LoaderArgs) {
  const me = await load(request, (o) => api.auth.me(undefined, o));
  if (!me) throw redirect('/login?next=/scoreboards/new');
  if (me.level < UserLevel.ADMIN) throw new Response(m.board_forbidden_create(), { status: 403 });
  return defaultBoardWindow(SITE_TIMEZONE);
}

export async function action({ request }: Route.ActionArgs) {
  const parsed = parseBoardForm(await request.formData());
  if (!parsed.ok) return parsed;
  const result = await submit(request, (o) => api.board.create(parsed.value, o));
  return result.ok ? redirect(`/scoreboards/${result.data.id}`) : result;
}

export const meta: Route.MetaFunction = () => [{ title: m.board_new_title() }];

export default function BoardNew({ loaderData, actionData }: Route.ComponentProps) {
  return (
    <Measure size="page">
      <PageHeader title={m.board_new_title()} />
      <BoardForm
        submitLabel={m.board_create()}
        result={actionData}
        values={{ title: '', announce: '', ...loaderData, allowJoin: true, users: '', problems: '' }}
      />
    </Measure>
  );
}
