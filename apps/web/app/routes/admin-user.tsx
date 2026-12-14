import { parseNetwork } from '@yato/contract';
import { Form, redirect } from 'react-router';
import { api, load, submit } from '~/lib/api.server';
import { m } from '~/paraglide/messages';
import {
  Button,
  Card,
  ControlLink,
  Field,
  FormFooter,
  Measure,
  Notice,
  PageHeader,
  SettingRow,
  SettingsList,
  Stack,
} from '~/ui';
import type { Route } from './+types/admin-user';

export async function loader({ request, params }: Route.LoaderArgs) {
  // The admin view of the account is admin-only, which also guards this page.
  const [account, user] = await Promise.all([
    load(request, (o) => api.admin.getUser({ username: params.username }, o)),
    load(request, (o) => api.user.get({ username: params.username }, o)),
  ]);
  return { ...user, allowedNetworks: account.allowedNetworks };
}

/** Addresses separated by spaces or commas; the first that is not one, if any. */
function readNetworks(text: string): { ok: true; networks: string[] } | { ok: false; error: string } {
  const networks: string[] = [];
  for (const entry of text.split(/[\s,]+/).filter(Boolean)) {
    const network = parseNetwork(entry);
    if (!network) return { ok: false, error: m.admin_network_invalid({ entry }) };
    if (!networks.includes(network.cidr)) networks.push(network.cidr);
  }
  return { ok: true, networks };
}

/** Form actions: saving the edits (the default), or clearing the account's rate limits (`intent=limits`). */
export async function action({ request, params }: Route.ActionArgs) {
  const form = await request.formData();
  const user = await load(request, (o) => api.user.get({ username: params.username }, o));
  if (form.get('intent') === 'limits') {
    const result = await submit(request, (o) => api.admin.resetUserRateLimits({ userId: user.id }, o));
    return {
      intent: 'limits' as const,
      ...result,
      message: m.admin_limits_cleared_user(),
    };
  }
  const newPassword = String(form.get('newPassword') ?? '');
  const username = String(form.get('username') ?? '').trim();
  const allowed = readNetworks(String(form.get('allowedNetworks') ?? ''));
  if (!allowed.ok) return { ok: false as const, error: allowed.error };
  const result = await submit(request, (o) =>
    api.admin.updateUser(
      {
        userId: user.id,
        // Only when changed, so an old name from before the current rules stays valid.
        ...(username.toLowerCase() !== user.username ? { username } : {}),
        nickname: String(form.get('nickname') ?? '').trim() || null,
        ...(newPassword ? { newPassword } : {}),
        allowedNetworks: allowed.networks,
      },
      o,
    ),
  );
  // A new username is a new address for this page.
  if (result.ok && username.toLowerCase() !== user.username) {
    throw redirect(`/admin/users/${encodeURIComponent(username.toLowerCase())}`);
  }
  return {
    ...result,
    message: newPassword ? m.admin_saved_logged_out() : m.admin_saved(),
  };
}

export const meta: Route.MetaFunction = ({ loaderData }) => [
  { title: m.admin_edit_user_title({ username: loaderData?.username ?? '' }) },
];

export default function AdminUser({ loaderData: user, actionData }: Route.ComponentProps) {
  const cleared = actionData && 'intent' in actionData ? actionData : null;
  const saved = cleared ? null : actionData;
  return (
    <Measure size="page">
      <PageHeader
        title={m.admin_edit_user({ username: user.username })}
        actions={<ControlLink to="/admin">{m.admin_back()}</ControlLink>}
      />
      <Stack gap="lg">
        <Card>
          <Form method="post">
            <Stack>
              <Notice result={saved} />
              <Field label={m.admin_column_username()} hint={m.admin_username_hint()}>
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
              <Field label={m.admin_nickname()}>
                <input name="nickname" defaultValue={user.nickname ?? ''} maxLength={30} />
              </Field>
              <Field label={m.admin_allowed_ips()} hint={m.admin_allowed_ips_hint()}>
                <input
                  name="allowedNetworks"
                  defaultValue={user.allowedNetworks.join(' ')}
                  spellCheck={false}
                  autoComplete="off"
                />
              </Field>
              <Field label={m.admin_new_password()} hint={m.admin_new_password_hint()}>
                <input name="newPassword" type="password" autoComplete="new-password" minLength={6} />
              </Field>
              <FormFooter>
                <Button>{m.admin_save_changes()}</Button>
              </FormFooter>
            </Stack>
          </Form>
        </Card>
        <Notice result={cleared} />
        <Card flush title={m.admin_rate_limits()}>
          <SettingsList>
            <SettingRow
              title={m.admin_clear_limits()}
              description={m.admin_clear_limits_body()}
              control={
                <Form method="post">
                  <input type="hidden" name="intent" value="limits" />
                  <Button variant="secondary">{m.admin_clear_limits()}</Button>
                </Form>
              }
            />
          </SettingsList>
        </Card>
      </Stack>
    </Measure>
  );
}
