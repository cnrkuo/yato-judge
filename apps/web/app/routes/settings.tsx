import { INTRODUCTION_MAX_LENGTH, LOCALES, type LocalePreference, type ThemePreference } from '@yato/contract';
import { Form, redirect, redirectDocument } from 'react-router';
import { SessionsCard } from '~/components/sessions-card';
import { api, load, submit } from '~/lib/api.server';
import { LOCALE_NAMES } from '~/lib/locale';
import { localeCookie } from '~/lib/locale.server';
import { signedOutHome } from '~/lib/signed-out.server';
import { m } from '~/paraglide/messages';
import { Button, Card, Field, Fieldset, FormFooter, Measure, Notice, PageHeader, Stack } from '~/ui';
import { MarkdownInput } from '~/ui/code';
import type { Route } from './+types/settings';

export async function loader({ request }: Route.LoaderArgs) {
  const me = await load(request, (o) => api.auth.me(undefined, o));
  if (!me) throw redirect('/login?next=/settings');
  const saved = new URL(request.url).searchParams.get('saved') === 'preferences';
  const [profile, sessions] = await Promise.all([
    load(request, (o) => api.user.get({ username: me.username }, o)),
    load(request, (o) => api.auth.listSessions(undefined, o)),
  ]);
  return { me, saved, profile, sessions };
}

export async function action({ request }: Route.ActionArgs) {
  const form = await request.formData();
  const text = (name: string) => String(form.get(name) ?? '').trim();

  if (form.get('intent') === 'preferences') {
    const locale = text('locale') as LocalePreference;
    const theme = text('theme') as ThemePreference;
    const result = await submit(request, (o) => api.user.updateProfile({ locale, theme }, o));
    if (!result.ok) return { intent: 'preferences', ...result };
    // Reloaded as a document, so the whole page comes back in the new language and palette.
    return redirect('/settings?saved=preferences', { headers: { 'Set-Cookie': localeCookie(result.data.locale) } });
  }

  if (form.get('intent') === 'password') {
    if (form.get('newPassword') !== form.get('repeat')) {
      return { intent: 'password', ok: false as const, error: m.settings_password_mismatch() };
    }
    const result = await submit(request, (o) =>
      api.user.changePassword(
        { oldPassword: String(form.get('oldPassword') ?? ''), newPassword: String(form.get('newPassword') ?? '') },
        o,
      ),
    );
    return { intent: 'password', ...result, message: m.settings_password_changed() };
  }

  if (form.get('intent') === 'end-session') {
    const result = await submit(request, (o) => api.auth.endSession({ id: text('id') }, o));
    return { intent: 'sessions', ...result, message: m.settings_session_ended() };
  }

  if (form.get('intent') === 'end-all-sessions') {
    const result = await submit(request, (o) => api.auth.endAllSessions(undefined, o));
    if (!result.ok) return { intent: 'sessions', ...result };
    // A new document, as after logging out: home comes back in the next visitor's language and palette.
    const { headers } = await signedOutHome();
    return redirectDocument('/', { headers });
  }

  // Saving clears every field left out, so only the profile form may do it.
  if (form.get('intent') !== 'profile') throw new Response(null, { status: 400 });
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
  return { intent: 'profile', ...result, message: m.settings_profile_saved() };
}

export const meta: Route.MetaFunction = () => [{ title: m.settings_title() }];

export default function Settings({ loaderData, actionData }: Route.ComponentProps) {
  const { me, profile } = loaderData;
  // The API substitutes a Gravatar when no picture is set; do not echo that back.
  const ownAvatar = profile.avatarUrl?.includes('gravatar.com/avatar/') ? '' : (profile.avatarUrl ?? '');
  return (
    <Measure size="page">
      <Stack gap="lg">
        <PageHeader title={m.settings_title()} />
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
              <Field label={m.settings_theme()} hint={m.settings_theme_hint()}>
                <select name="theme" defaultValue={me.theme}>
                  <option value="auto">{m.settings_theme_auto()}</option>
                  <option value="light">{m.settings_theme_light()}</option>
                  <option value="dark">{m.settings_theme_dark()}</option>
                </select>
              </Field>
              <FormFooter>
                <Button variant="secondary">{m.settings_save_preferences()}</Button>
              </FormFooter>
            </Stack>
          </Form>
        </Card>
        <Card title={m.settings_profile()}>
          <Form method="post">
            <Stack>
              <input type="hidden" name="intent" value="profile" />
              {actionData?.intent === 'profile' && <Notice result={actionData} />}
              <Field label={m.settings_email()}>
                <input value={me.email} disabled />
              </Field>
              <Field label={m.settings_username()} hint={m.settings_username_hint()}>
                <input value={profile.username} disabled />
              </Field>
              <Field label={m.settings_nickname()} hint={m.settings_nickname_hint()}>
                <input name="nickname" defaultValue={profile.nickname ?? ''} maxLength={30} />
              </Field>
              <Field label={m.settings_avatar()} hint={m.settings_avatar_hint()}>
                <input name="avatarUrl" type="url" defaultValue={ownAvatar} maxLength={500} />
              </Field>
              <Fieldset label={m.settings_introduction()} hint={m.settings_introduction_hint()}>
                <MarkdownInput
                  name="introduction"
                  label={m.settings_introduction()}
                  rows={8}
                  defaultValue={profile.introduction ?? ''}
                  maxLength={INTRODUCTION_MAX_LENGTH}
                />
              </Fieldset>
              <FormFooter>
                <Button variant="secondary">{m.settings_save_profile()}</Button>
              </FormFooter>
            </Stack>
          </Form>
        </Card>

        <Card title={m.settings_password()}>
          <Form method="post">
            <Stack>
              <input type="hidden" name="intent" value="password" />
              {actionData?.intent === 'password' && <Notice result={actionData} />}
              <Field label={m.settings_current_password()}>
                <input name="oldPassword" type="password" autoComplete="current-password" required />
              </Field>
              <Field label={m.settings_new_password()} hint={m.settings_password_hint()}>
                <input name="newPassword" type="password" autoComplete="new-password" minLength={6} required />
              </Field>
              <Field label={m.settings_repeat_password()}>
                <input name="repeat" type="password" autoComplete="new-password" minLength={6} required />
              </Field>
              <FormFooter>
                <Button variant="secondary">{m.settings_change_password()}</Button>
              </FormFooter>
            </Stack>
          </Form>
        </Card>
        <SessionsCard
          sessions={loaderData.sessions}
          result={actionData?.intent === 'sessions' ? actionData : undefined}
        />
      </Stack>
    </Measure>
  );
}
