import { INTRODUCTION_MAX_LENGTH, USERNAME_CHANGES_PER_YEAR } from '@yato/contract';
import { Form, redirect } from 'react-router';
import { api, load, submit } from '~/lib/api.server';
import { m } from '~/paraglide/messages';
import { Button, Card, css, Field, Measure, Notice, Stack } from '~/ui';
import type { Route } from './+types/settings';

export async function loader({ request }: Route.LoaderArgs) {
  const me = await load(request, (o) => api.auth.me(undefined, o));
  if (!me) throw redirect('/login?next=/settings');
  return { me, profile: await load(request, (o) => api.user.get({ username: me.username }, o)) };
}

export async function action({ request }: Route.ActionArgs) {
  const form = await request.formData();
  const text = (name: string) => String(form.get(name) ?? '').trim();

  if (form.get('intent') === 'password') {
    if (form.get('newPassword') !== form.get('repeat')) {
      return { intent: 'password', ok: false as const, error: m.form_error_password_mismatch() };
    }
    const result = await submit(request, (o) =>
      api.user.changePassword(
        { oldPassword: String(form.get('oldPassword') ?? ''), newPassword: String(form.get('newPassword') ?? '') },
        o,
      ),
    );
    return { intent: 'password', ...result, message: m.settings_password_changed() };
  }

  // Send the username only when it changed: a change counts against the
  // yearly limit, and an old name from before the current rules stays valid.
  const me = await load(request, (o) => api.auth.me(undefined, o));
  const username = text('username');
  const renamed = username.toLowerCase() !== me?.username;
  const result = await submit(request, (o) =>
    api.user.updateProfile(
      {
        ...(renamed ? { username } : {}),
        nickname: text('nickname') || null,
        introduction: text('introduction') || null,
        avatarUrl: text('avatarUrl') || null,
      },
      o,
    ),
  );
  return { intent: 'profile', ...result, message: m.settings_profile_saved() };
}

export const meta: Route.MetaFunction = () => [{ title: m.nav_settings() }];

export default function Settings({ loaderData, actionData }: Route.ComponentProps) {
  const { me, profile } = loaderData;
  // The API substitutes a Gravatar when no picture is set; do not echo that back.
  const ownAvatar = profile.avatarUrl?.includes('gravatar.com/avatar/') ? '' : (profile.avatarUrl ?? '');
  return (
    <Measure size="page">
      <Stack gap="lg">
        <h1>{m.nav_settings()}</h1>
        <Card title={m.settings_profile()}>
          <Form method="post">
            <Stack>
              <input type="hidden" name="intent" value="profile" />
              {actionData?.intent === 'profile' && <Notice result={actionData} />}
              <Field label={m.form_email()}>
                <input value={me.email} disabled />
              </Field>
              <Field
                label={m.form_username()}
                hint={m.settings_username_hint({
                  changes: m.settings_username_changes({ count: USERNAME_CHANGES_PER_YEAR }),
                })}>
                <input
                  name="username"
                  defaultValue={profile.username}
                  autoCapitalize="none"
                  spellCheck={false}
                  minLength={2}
                  maxLength={30}
                  required
                />
              </Field>
              <Field label={m.form_nickname()} hint={m.settings_optional()}>
                <input name="nickname" defaultValue={profile.nickname ?? ''} maxLength={30} />
              </Field>
              <Field label={m.settings_avatar()} hint={m.settings_avatar_hint()}>
                <input name="avatarUrl" type="url" defaultValue={ownAvatar} maxLength={500} />
              </Field>
              <Field label={m.settings_introduction()} hint={m.settings_introduction_hint()}>
                <textarea
                  className={css.monoInput}
                  name="introduction"
                  rows={8}
                  defaultValue={profile.introduction ?? ''}
                  maxLength={INTRODUCTION_MAX_LENGTH}
                />
              </Field>
              <div>
                <Button>{m.settings_save_profile()}</Button>
              </div>
            </Stack>
          </Form>
        </Card>

        <Card title={m.form_password()}>
          <Form method="post">
            <Stack>
              <input type="hidden" name="intent" value="password" />
              {actionData?.intent === 'password' && <Notice result={actionData} />}
              <Field label={m.settings_current_password()}>
                <input name="oldPassword" type="password" autoComplete="current-password" required />
              </Field>
              <Field label={m.form_new_password()}>
                <input name="newPassword" type="password" autoComplete="new-password" minLength={6} required />
              </Field>
              <Field label={m.settings_repeat_new_password()}>
                <input name="repeat" type="password" autoComplete="new-password" minLength={6} required />
              </Field>
              <div>
                <Button variant="secondary">{m.settings_change_password()}</Button>
              </div>
            </Stack>
          </Form>
        </Card>
      </Stack>
    </Measure>
  );
}
