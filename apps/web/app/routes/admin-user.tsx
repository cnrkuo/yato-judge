import { Form, redirect } from 'react-router';
import { api, load, submit } from '~/lib/api.server';
import { m } from '~/paraglide/messages';
import { Button, ButtonLink, Card, Field, Measure, Notice, PageHeader, Stack } from '~/ui';
import type { Route } from './+types/admin-user';

export async function loader({ request, params }: Route.LoaderArgs) {
  // Listing users is admin-only, which also guards this page.
  await load(request, (o) => api.admin.listUsers({ pageSize: 1 }, o));
  return load(request, (o) => api.user.get({ username: params.username }, o));
}

export async function action({ request, params }: Route.ActionArgs) {
  const form = await request.formData();
  const newPassword = String(form.get('newPassword') ?? '');
  const user = await load(request, (o) => api.user.get({ username: params.username }, o));
  const username = String(form.get('username') ?? '').trim();
  const result = await submit(request, (o) =>
    api.admin.updateUser(
      {
        userId: user.id,
        // Only when changed, so an old name from before the current rules stays valid.
        ...(username.toLowerCase() !== user.username ? { username } : {}),
        nickname: String(form.get('nickname') ?? '').trim() || null,
        ...(newPassword ? { newPassword } : {}),
      },
      o,
    ),
  );
  // A new username is a new address for this page.
  if (result.ok && username.toLowerCase() !== user.username) {
    throw redirect(`/admin/users/${encodeURIComponent(username.toLowerCase())}`);
  }
  return { ...result, message: newPassword ? m.admin_user_saved_logged_out() : m.common_saved() };
}

export const meta: Route.MetaFunction = ({ loaderData }) => [
  { title: m.admin_user_meta({ username: loaderData?.username ?? '' }) },
];

export default function AdminUser({ loaderData: user, actionData }: Route.ComponentProps) {
  return (
    <Measure size="page">
      <PageHeader
        title={m.admin_user_title({ username: user.username })}
        actions={<ButtonLink to="/admin">{m.admin_user_back()}</ButtonLink>}
      />
      <Card>
        <Form method="post">
          <Stack>
            <Notice result={actionData} />
            <Field label={m.form_username()} hint={m.admin_user_username_hint()}>
              <input
                name="username"
                defaultValue={user.username}
                autoCapitalize="none"
                spellCheck={false}
                minLength={2}
                maxLength={30}
                required
              />
            </Field>
            <Field label={m.form_nickname()}>
              <input name="nickname" defaultValue={user.nickname ?? ''} maxLength={30} />
            </Field>
            <Field label={m.form_new_password()} hint={m.admin_user_new_password_hint()}>
              <input name="newPassword" type="password" autoComplete="new-password" minLength={6} />
            </Field>
            <div>
              <Button>{m.common_save()}</Button>
            </div>
          </Stack>
        </Form>
      </Card>
    </Measure>
  );
}
