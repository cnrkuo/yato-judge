import {
  ContestStyle,
  LANGUAGE_LABEL,
  LANGUAGES,
  type Language,
  RegisterType,
  SUBMIT_COOLDOWN_MAX_SEC,
} from '@yato/contract';
import { Form, useNavigation } from 'react-router';
import { rich } from '~/lib/rich';
import { isoToLocalInput } from '~/lib/time';
import { m } from '~/paraglide/messages';
import { Button, Card, CheckField, CheckGroup, css, Field, Grid, Notice, Stack, useRoot } from '~/ui';

export interface ContestFormValues {
  title: string;
  description: string;
  style: ContestStyle;
  startAt: string;
  endAt: string;
  registerType: RegisterType;
  registerPassword: string;
  freezeSec: number;
  penaltySec: number;
  /** Allowed languages; empty for any, which shows every box checked. */
  languages: Language[];
  /** Seconds between a participant's submissions; null for the site's default. */
  submitCooldownSec: number | null;
  /** Already formatted, one problem per line. */
  problems: string;
}

/** Shared by the "new contest" and "edit contest" pages; parsed by `parseContestForm`. */
export function ContestForm({
  values,
  result,
  submitLabel,
}: {
  values: ContestFormValues;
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
          <Field label={m.contest_form_description()} hint={m.contest_form_description_hint()}>
            <textarea className={css.monoInput} name="description" rows={6} defaultValue={values.description} />
          </Field>

          <Grid columns={2}>
            <Field label={m.contest_form_starts()} hint={m.form_times_in_zone({ zone: timeZone })}>
              <input
                type="datetime-local"
                name="startAt"
                defaultValue={isoToLocalInput(values.startAt, timeZone)}
                required
              />
            </Field>
            <Field label={m.contest_form_ends()}>
              <input
                type="datetime-local"
                name="endAt"
                defaultValue={isoToLocalInput(values.endAt, timeZone)}
                required
              />
            </Field>
            <Field label={m.contest_form_rules()}>
              <select name="style" defaultValue={values.style}>
                <option value={ContestStyle.ICPC}>{m.contest_form_rules_icpc()}</option>
                <option value={ContestStyle.IOI}>{m.contest_form_rules_ioi()}</option>
              </select>
            </Field>
            <Field label={m.contest_form_penalty()} hint={m.contest_form_penalty_hint()}>
              <input
                type="number"
                name="penaltyMin"
                min={0}
                max={1440}
                defaultValue={Math.round(values.penaltySec / 60)}
              />
            </Field>
            <Field label={m.contest_form_registration()}>
              <select name="registerType" defaultValue={values.registerType}>
                <option value={RegisterType.OPEN}>{m.contest_form_register_open()}</option>
                <option value={RegisterType.PASSWORD}>{m.contest_form_register_password()}</option>
                <option value={RegisterType.PERMIT_REQUIRED}>{m.contest_form_register_permit()}</option>
                <option value={RegisterType.CLOSED}>{m.contest_form_register_closed()}</option>
              </select>
            </Field>
            <Field label={m.contest_form_password()} hint={m.contest_form_password_hint()}>
              <input
                name="registerPassword"
                defaultValue={values.registerPassword}
                maxLength={100}
                autoComplete="off"
              />
            </Field>
            <Field label={m.contest_form_freeze()} hint={m.contest_form_freeze_hint()}>
              <input type="number" name="freezeMin" min={0} defaultValue={Math.round(values.freezeSec / 60)} />
            </Field>
            <Field label={m.contest_form_cooldown()} hint={m.contest_form_cooldown_hint()}>
              <input
                type="number"
                name="submitCooldownSec"
                min={0}
                max={SUBMIT_COOLDOWN_MAX_SEC}
                placeholder={m.contest_form_cooldown_placeholder()}
                defaultValue={values.submitCooldownSec ?? ''}
              />
            </Field>
          </Grid>

          <CheckGroup label={m.contest_form_languages()} hint={m.contest_form_languages_hint()}>
            <Grid columns={2}>
              {LANGUAGES.map((language) => (
                <CheckField
                  key={language}
                  name="languages"
                  value={language}
                  label={LANGUAGE_LABEL[language]}
                  defaultChecked={values.languages.length === 0 || values.languages.includes(language)}
                />
              ))}
            </Grid>
          </CheckGroup>

          <Field
            label={m.form_problems()}
            hint={rich(m.contest_form_problems_hint, { syntax: <code>{m.contest_form_problems_syntax()}</code> })}>
            <textarea
              className={css.monoInput}
              name="problems"
              rows={6}
              placeholder={'A 12\nB 15\nC 9 readonly'}
              defaultValue={values.problems}
            />
          </Field>
          <div>
            <Button busy={busy}>{submitLabel}</Button>
          </div>
        </Stack>
      </Form>
    </Card>
  );
}
