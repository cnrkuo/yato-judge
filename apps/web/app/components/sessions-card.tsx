import type { Session } from '@yato/contract';
import { useId } from 'react';
import { Form, useSubmit } from 'react-router';
import { rich } from '~/lib/rich';
import { m } from '~/paraglide/messages';
import { Badge, Button, Card, CardBody, Notice, SettingRow, SettingsList, Time } from '~/ui';
import { Confirm } from '~/ui/overlays/confirm';

/** "Firefox on Windows · 192.168.222.14", as much of it as is known. */
function sessionName({ browser, system, address }: Session): string {
  const known = browser ?? m.settings_session_unknown_browser();
  const device = system ? m.settings_session_device({ browser: known, system }) : known;
  return address ? `${device} · ${address}` : device;
}

function lastUse({ active, lastActiveAt }: Session) {
  if (active) return m.settings_session_active_now();
  return (
    lastActiveAt &&
    rich((inputs) => m.settings_session_last_active(inputs), { time: <Time value={lastActiveAt} precision="minute" /> })
  );
}

function SessionRow({ session }: { session: Session }) {
  // Sessions can share a name: the sign-in time then tells their buttons apart.
  const detailsId = useId();
  const name = sessionName(session);
  const used = lastUse(session);
  const button = (
    <Button
      variant="secondary"
      size="sm"
      aria-label={m.settings_session_sign_out_named({ session: name })}
      aria-describedby={detailsId}>
      {m.settings_session_sign_out()}
    </Button>
  );
  return (
    <SettingRow
      title={
        <>
          {name} {session.current && <Badge>{m.settings_session_current()}</Badge>}
        </>
      }
      descriptionId={detailsId}
      description={
        <>
          {rich((inputs) => m.settings_session_signed_in(inputs), {
            time: <Time value={session.createdAt} precision="minute" />,
          })}
          {used && <> · {used}</>}
        </>
      }
      control={
        // Ending the session in use is an ordinary log out, as in the header's menu.
        session.current ? (
          <Form method="post" action="/logout" reloadDocument>
            {button}
          </Form>
        ) : (
          <Form method="post">
            <input type="hidden" name="intent" value="end-session" />
            <input type="hidden" name="id" value={session.id} />
            {button}
          </Form>
        )
      }
    />
  );
}

/** Where the account is signed in, with a way to end any one session or all of them. */
export function SessionsCard({
  sessions,
  result,
}: {
  sessions: Session[];
  result?: { ok: boolean; error?: string; message?: string } | null;
}) {
  const submit = useSubmit();
  return (
    <Card
      flush
      title={m.settings_sessions()}
      footer={
        <Confirm
          trigger={<Button variant="danger">{m.settings_sessions_sign_out_all()}</Button>}
          title={m.settings_sessions_sign_out_all_title()}
          confirmLabel={m.settings_sessions_sign_out_all()}
          onConfirm={() => submit({ intent: 'end-all-sessions' }, { method: 'post' })}>
          {m.settings_sessions_sign_out_all_body()}
        </Confirm>
      }>
      {result && (
        <CardBody>
          <Notice result={result} />
        </CardBody>
      )}
      <SettingsList>
        {sessions.map((session) => (
          <SessionRow key={session.id} session={session} />
        ))}
      </SettingsList>
    </Card>
  );
}
