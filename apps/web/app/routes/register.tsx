import { Form, Link, redirect, useNavigation } from 'react-router';
import { api, submit } from '~/lib/api.server';
import { rich } from '~/lib/rich';
import { startSession } from '~/lib/session.server';
import { m } from '~/paraglide/messages';
import { Button, Card, Field, Measure, Muted, Notice, PageHeader, Stack } from '~/ui';
import type { Route } from './+types/register';

export async function action({ request }: Route.ActionArgs) {
  const form = await request.formData();
  const password = String(form.get('password') ?? '');
  if (password !== form.get('repeat')) return { ok: false as const, error: m.register_mismatch() };
  const result = await submit(request, (o) =>
    api.auth.register(
      { email: String(form.get('email') ?? ''), username: String(form.get('username') ?? ''), password },
      o,
    ),
  );
  if (!result.ok) return result;
  return redirect('/', { headers: { 'Set-Cookie': await startSession(result.data.token) } });
}

export const meta: Route.MetaFunction = () => [{ title: m.register_title() }];

export default function Register({ actionData }: Route.ComponentProps) {
  const busy = useNavigation().state !== 'idle';
  return (
    <Measure size="form">
      <Stack>
        <PageHeader title={m.register_title()} />
        <Card>
          <Form method="post">
            <Stack>
              <Notice result={actionData} />
              <Field label={m.register_email()}>
                <input name="email" type="email" autoComplete="email" maxLength={64} required />
              </Field>
              <Field label={m.register_username()} hint={m.register_username_hint()}>
                <input
                  name="username"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  minLength={2}
                  maxLength={30}
                  required
                />
              </Field>
              <Field label={m.register_password()} hint={m.register_password_hint()}>
                <input name="password" type="password" autoComplete="new-password" minLength={6} required />
              </Field>
              <Field label={m.register_repeat()}>
                <input name="repeat" type="password" autoComplete="new-password" minLength={6} required />
              </Field>
              <Button block busy={busy}>
                {m.register_submit()}
              </Button>
            </Stack>
          </Form>
        </Card>
        <Muted small>
          {rich((inputs) => m.register_have_account(inputs), { login: <Link to="/login">{m.login_title()}</Link> })}
        </Muted>
      </Stack>
    </Measure>
  );
}
