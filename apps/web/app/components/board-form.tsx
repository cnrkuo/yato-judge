import { Form, useNavigation } from 'react-router';
import { isoToLocalInput } from '~/lib/time';
import { m } from '~/paraglide/messages';
import { Button, Card, CheckField, css, Field, Grid, Notice, Stack, useRoot } from '~/ui';

export interface BoardFormValues {
  title: string;
  announce: string;
  startAt: string;
  endAt: string;
  allowJoin: boolean;
  /** Already formatted for the textareas. */
  users: string;
  problems: string;
}

/** Shared by the "new scoreboard" and "edit scoreboard" pages; parsed by `parseBoardForm`. */
export function BoardForm({
  values,
  result,
  submitLabel,
}: {
  values: BoardFormValues;
  result?: { ok: boolean; error?: string; message?: string } | null;
  submitLabel: string;
}) {
  const { timeZone } = useRoot();
  const busy = useNavigation().state === 'submitting';
  return (
    <Card>
      <Form method="post">
        <Stack>
          <Notice result={result} />
          <Field label={m.form_title()}>
            <input name="title" defaultValue={values.title} maxLength={200} required />
          </Field>
          <Field label={m.board_form_announcement()} hint={m.board_form_announcement_hint()}>
            <textarea className={css.monoInput} name="announce" rows={5} defaultValue={values.announce} />
          </Field>
          <Grid columns={2}>
            <Field label={m.board_form_from()} hint={m.form_times_in_zone({ zone: timeZone })}>
              <input
                type="datetime-local"
                name="startAt"
                defaultValue={isoToLocalInput(values.startAt, timeZone)}
                required
              />
            </Field>
            <Field label={m.board_form_until()} hint={m.board_form_until_hint()}>
              <input
                type="datetime-local"
                name="endAt"
                defaultValue={isoToLocalInput(values.endAt, timeZone)}
                required
              />
            </Field>
          </Grid>
          <Field
            label={m.form_problems()}
            hint={m.board_form_problems_hint({ syntax: m.board_form_problems_syntax() })}>
            <textarea
              className={css.monoInput}
              name="problems"
              rows={6}
              placeholder={m.board_form_problems_placeholder()}
              defaultValue={values.problems}
            />
          </Field>
          <Field label={m.board_form_users()} hint={m.board_form_users_hint()}>
            <textarea
              className={css.monoInput}
              name="users"
              rows={4}
              placeholder="3, 8, 21"
              defaultValue={values.users}
            />
          </Field>
          <CheckField name="allowJoin" defaultChecked={values.allowJoin} label={m.board_form_allow_join()} />
          <div>
            <Button busy={busy}>{submitLabel}</Button>
          </div>
        </Stack>
      </Form>
    </Card>
  );
}
