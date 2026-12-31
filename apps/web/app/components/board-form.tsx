import { Form, useNavigation } from 'react-router';
import { isoToLocalInput } from '~/lib/local-time';
import { m } from '~/paraglide/messages';
import { Button, Card, CheckField, css, Field, Fieldset, FormFooter, Grid, Notice, Stack, useRoot } from '~/ui';
import { MarkdownInput } from '~/ui/code';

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
          <Field label={m.ui_title()}>
            <input name="title" defaultValue={values.title} maxLength={200} required />
          </Field>
          <Fieldset label={m.board_announcement()} hint={m.board_announcement_hint()}>
            <MarkdownInput name="announce" label={m.board_announcement()} rows={5} defaultValue={values.announce} />
          </Fieldset>
          <Grid columns={2}>
            <Field label={m.board_count_from()} hint={m.ui_times_in_zone({ timeZone })}>
              <input
                type="datetime-local"
                name="startAt"
                defaultValue={isoToLocalInput(values.startAt, timeZone)}
                required
              />
            </Field>
            <Field label={m.board_until()} hint={m.board_until_hint()}>
              <input
                type="datetime-local"
                name="endAt"
                defaultValue={isoToLocalInput(values.endAt, timeZone)}
                required
              />
            </Field>
          </Grid>
          <Field label={m.board_problems()} hint={m.board_problems_hint()}>
            <textarea
              className={css.monoInput}
              name="problems"
              rows={6}
              placeholder={'12\n15 warm-up\n9'}
              defaultValue={values.problems}
            />
          </Field>
          <Field label={m.board_users()} hint={m.board_users_hint()}>
            <textarea
              className={css.monoInput}
              name="users"
              rows={4}
              placeholder="ann, bob, 11003027"
              defaultValue={values.users}
            />
          </Field>
          <CheckField name="allowJoin" defaultChecked={values.allowJoin} label={m.board_allow_join()} />
        </Stack>
        <FormFooter sticky>
          <Button busy={busy}>{submitLabel}</Button>
        </FormFooter>
      </Form>
    </Card>
  );
}
