import { parseNetwork } from '@yato/contract';
import { Form, redirect } from 'react-router';
import { api, load, submit } from '~/lib/api.server';
import { Button, ButtonLink, Card, Field, Measure, Notice, PageHeader, Stack } from '~/ui';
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
    if (!network) return { ok: false, error: `"${entry}" is not an IP address or network, like 192.168.222.27` };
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
      message: "Account rate limits cleared. Limits on this user's address still apply.",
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
  return { ...result, message: newPassword ? 'Saved. The user has been logged out everywhere.' : 'Saved.' };
}

export const meta: Route.MetaFunction = ({ loaderData }) => [{ title: `Edit user ${loaderData?.username ?? ''}` }];

export default function AdminUser({ loaderData: user, actionData }: Route.ComponentProps) {
  const cleared = actionData && 'intent' in actionData ? actionData : null;
  const saved = cleared ? null : actionData;
  return (
    <Measure size="page">
      <PageHeader
        title={`Edit ${user.username}`}
        actions={<ButtonLink to="/admin">Back to administration</ButtonLink>}
      />
      <Stack gap="lg">
        <Card>
          <Form method="post">
            <Stack>
              <Notice result={saved} />
              <Field
                label="Username"
                hint="2–30 lowercase letters, digits, dots and underscores, at most two dots in a row; digits alone are fine, such as a student number. Users cannot change their own username.">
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
              <Field label="Nickname">
                <input name="nickname" defaultValue={user.nickname ?? ''} maxLength={30} />
              </Field>
              <Field
                label="Allowed IP addresses"
                hint="Separated by spaces, like 192.168.222.27. While the IP restriction is on, this account can only be used from these addresses. The last number of the first address picks the user's problem variants. Leave empty to allow any address.">
                <input
                  name="allowedNetworks"
                  defaultValue={user.allowedNetworks.join(' ')}
                  spellCheck={false}
                  autoComplete="off"
                />
              </Field>
              <Field
                label="New password"
                hint="At least 6 characters. Leave empty to keep the current one; the old password is not needed.">
                <input name="newPassword" type="password" autoComplete="new-password" minLength={6} />
              </Field>
              <div>
                <Button>Save changes</Button>
              </div>
            </Stack>
          </Form>
        </Card>
        <Card>
          <Form method="post">
            <input type="hidden" name="intent" value="limits" />
            <Stack>
              <Notice result={cleared} />
              <p>
                Clears this account's failed logins and wrong passwords. Limits on the address it logs in from, shared
                with everyone there, still apply.
              </p>
              <div>
                <Button variant="secondary">Clear rate limits</Button>
              </div>
            </Stack>
          </Form>
        </Card>
      </Stack>
    </Measure>
  );
}
