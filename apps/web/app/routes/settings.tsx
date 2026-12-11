import { INTRODUCTION_MAX_LENGTH, LOCALES, type LocalePreference } from '@yato/contract';
import { Form, redirect } from 'react-router';
import { api, load, submit } from '~/lib/api.server';
import { LOCALE_NAMES } from '~/lib/locale';
import { localeCookie } from '~/lib/locale.server';
import { m } from '~/paraglide/messages';
import { Button, Card, Field, Fieldset, Measure, Notice, Stack } from '~/ui';
import { MarkdownInput } from '~/ui/code';
import type { Route } from './+types/settings';

export async function loader({ request }: Route.LoaderArgs) {
  const me = await load(request, (o) => api.auth.me(undefined, o));
  if (!me) throw redirect('/login?next=/settings');
  const saved = new URL(request.url).searchParams.get('saved') === 'preferences';
  return { me, saved, profile: await load(request, (o) => api.user.get({ username: me.username }, o)) };
}

export async function action({ request }: Route.ActionArgs) {
  const form = await request.formData();
  const text = (name: string) => String(form.get(name) ?? '').trim();

  if (form.get('intent') === 'preferences') {
    const locale = text('locale') as LocalePreference;
    const result = await submit(request, (o) => api.user.updateProfile({ locale }, o));
    if (!result.ok) return { intent: 'preferences', ...result };
    // Reloaded as a document, so the whole page comes back in the new language.
    return redirect('/settings?saved=preferences', { headers: { 'Set-Cookie': localeCookie(result.data.locale) } });
  }

  if (form.get('intent') === 'password') {
    if (form.get('newPassword') !== form.get('repeat')) {
      return { intent: 'password', ok: false as const, error: 'The two new passwords do not match' };
    }
    const result = await submit(request, (o) =>
      api.user.changePassword(
        { oldPassword: String(form.get('oldPassword') ?? ''), newPassword: String(form.get('newPassword') ?? '') },
        o,
      ),
    );
    return { intent: 'password', ...result, message: 'Password changed. Your other sessions have been signed out.' };
  }

  const result = await submit(request, (o) =>
    api.user.updateProfile(
      {
        nickname: text('nickname') || null,
        introduction: text('introduction') || null,
        avatarUrl: text('avatarUrl') || null,
      },
      o,
    ),
  );
  return { intent: 'profile', ...result, message: 'Profile saved.' };
}

export const meta: Route.MetaFunction = () => [{ title: 'Settings' }];

export default function Settings({ loaderData, actionData }: Route.ComponentProps) {
  const { me, profile } = loaderData;
  // The API substitutes a Gravatar when no picture is set; do not echo that back.
  const ownAvatar = profile.avatarUrl?.includes('gravatar.com/avatar/') ? '' : (profile.avatarUrl ?? '');
  return (
    <Measure size="page">
      <Stack gap="lg">
        <h1>Settings</h1>
        <Card title={m.settings_preferences()}>
          <Form method="post" reloadDocument>
            <Stack>
              <input type="hidden" name="intent" value="preferences" />
              {actionData?.intent === 'preferences' && <Notice result={actionData} />}
              {loaderData.saved && <Notice result={{ ok: true, message: m.settings_preferences_saved() }} />}
              <Field label={m.settings_language()} hint={m.settings_language_hint()}>
                <select name="locale" defaultValue={me.locale}>
                  <option value="auto">{m.settings_language_auto()}</option>
                  {LOCALES.map((locale) => (
                    <option key={locale} value={locale}>
                      {LOCALE_NAMES[locale]}
                    </option>
                  ))}
                </select>
              </Field>
              <div>
                <Button variant="secondary">Save preferences</Button>
              </div>
            </Stack>
          </Form>
        </Card>
        <Card title="Profile">
          <Form method="post">
            <Stack>
              <input type="hidden" name="intent" value="profile" />
              {actionData?.intent === 'profile' && <Notice result={actionData} />}
              <Field label="E-mail">
                <input value={me.email} disabled />
              </Field>
              <Field label="Username" hint="Ask an administrator to change it.">
                <input value={profile.username} disabled />
              </Field>
              <Field label="Nickname" hint="Optional.">
                <input name="nickname" defaultValue={profile.nickname ?? ''} maxLength={30} />
              </Field>
              <Field
                label="Avatar URL"
                hint="Optional link to an image. Without one, your Gravatar (the picture linked to your e-mail) is shown.">
                <input name="avatarUrl" type="url" defaultValue={ownAvatar} maxLength={500} />
              </Field>
              <Fieldset
                label="Self-introduction"
                hint="Shown on your profile. Markdown with TeX math, like problem statements.">
                <MarkdownInput
                  name="introduction"
                  label="Self-introduction"
                  rows={8}
                  defaultValue={profile.introduction ?? ''}
                  maxLength={INTRODUCTION_MAX_LENGTH}
                />
              </Fieldset>
              <div>
                <Button>Save profile</Button>
              </div>
            </Stack>
          </Form>
        </Card>

        <Card title="Password">
          <Form method="post">
            <Stack>
              <input type="hidden" name="intent" value="password" />
              {actionData?.intent === 'password' && <Notice result={actionData} />}
              <Field label="Current password">
                <input name="oldPassword" type="password" autoComplete="current-password" required />
              </Field>
              <Field label="New password" hint="At least 6 characters.">
                <input name="newPassword" type="password" autoComplete="new-password" minLength={6} required />
              </Field>
              <Field label="Repeat new password">
                <input name="repeat" type="password" autoComplete="new-password" minLength={6} required />
              </Field>
              <div>
                <Button variant="secondary">Change password</Button>
              </div>
            </Stack>
          </Form>
        </Card>
      </Stack>
    </Measure>
  );
}
