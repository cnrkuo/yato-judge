import { Form, Link, redirect, useNavigation } from 'react-router';
import { api, as, submit } from '~/lib/api.server';
import { localeCookie } from '~/lib/locale.server';
import { rich } from '~/lib/rich';
import { getToken, startSession } from '~/lib/session.server';
import { m } from '~/paraglide/messages';
import { Button, Card, Field, Measure, Muted, Notice, PageHeader, Stack } from '~/ui';
import type { Route } from './+types/login';

/**
 * Only same-site paths are accepted as a post-login destination. Whitespace
 * is refused anywhere in one: browsers drop tabs from a URL, so one between
 * two slashes hides a `//host`, and React Router resolves `/./<tab>/host` to
 * that only after its own check for other sites.
 */
function safeNext(value: FormDataEntryValue | string | null): string {
  return typeof value === 'string' && /^\/(?![/\\])\S*$/.test(value) ? value : '/';
}

export async function loader({ request }: Route.LoaderArgs) {
  const next = safeNext(new URL(request.url).searchParams.get('next'));
  if (await getToken(request)) {
    const user = await api.auth.me(undefined, await as(request));
    if (user) throw redirect(next);
  }
  return { next };
}

export async function action({ request }: Route.ActionArgs) {
  const form = await request.formData();
  const result = await submit(request, (o) =>
    api.auth.login(
      { identifier: String(form.get('identifier') ?? ''), password: String(form.get('password') ?? '') },
      o,
    ),
  );
  if (!result.ok) return result;
  const headers = new Headers();
  headers.append('Set-Cookie', await startSession(result.data.token));
  // This computer may have been used in another language: show this user theirs.
  headers.append('Set-Cookie', localeCookie(result.data.user.locale));
  return redirect(safeNext(form.get('next')), { headers });
}

export const meta: Route.MetaFunction = () => [{ title: m.login_title() }];

export default function Login({ loaderData, actionData }: Route.ComponentProps) {
  const busy = useNavigation().state !== 'idle';
  return (
    <Measure size="form">
      <Stack>
        <PageHeader title={m.login_title()} />
        <Card>
          <Form method="post">
            <Stack>
              <input type="hidden" name="next" value={loaderData.next} />
              <Notice result={actionData} />
              <Field label={m.login_identifier()}>
                <input name="identifier" autoComplete="username" required />
              </Field>
              <Field label={m.login_password()}>
                <input name="password" type="password" autoComplete="current-password" required />
              </Field>
              <Button block busy={busy}>
                {m.login_submit()}
              </Button>
            </Stack>
          </Form>
        </Card>
        <Muted small>
          {rich((inputs) => m.login_no_account(inputs), { register: <Link to="/register">{m.register_title()}</Link> })}
        </Muted>
      </Stack>
    </Measure>
  );
}
