import {
  ContestStyle,
  LANGUAGE_LABEL,
  LANGUAGES,
  type Language,
  RegisterType,
  SUBMIT_COOLDOWN_MAX_SEC,
} from '@yato/contract';
import { Form, useNavigation } from 'react-router';
import { isoToLocalInput } from '~/lib/time';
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
  /** Already formatted, one address or network per line. */
  labNetworks: string;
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
          <Field label="Title">
            <input name="title" defaultValue={values.title} maxLength={200} required />
          </Field>
          <Field label="Description" hint="Markdown; shown on the contest page to everyone.">
            <textarea className={css.monoInput} name="description" rows={6} defaultValue={values.description} />
          </Field>

          <Grid columns={2}>
            <Field label="Starts" hint={`Times are in ${timeZone}.`}>
              <input
                type="datetime-local"
                name="startAt"
                defaultValue={isoToLocalInput(values.startAt, timeZone)}
                required
              />
            </Field>
            <Field label="Ends">
              <input
                type="datetime-local"
                name="endAt"
                defaultValue={isoToLocalInput(values.endAt, timeZone)}
                required
              />
            </Field>
            <Field label="Rules">
              <select name="style" defaultValue={values.style}>
                <option value={ContestStyle.ICPC}>ICPC — solved count, then penalty time</option>
                <option value={ContestStyle.IOI}>IOI — sum of best scores</option>
              </select>
            </Field>
            <Field label="Penalty per rejected attempt (minutes)" hint="ICPC only.">
              <input
                type="number"
                name="penaltyMin"
                min={0}
                max={1440}
                defaultValue={Math.round(values.penaltySec / 60)}
              />
            </Field>
            <Field label="Registration">
              <select name="registerType" defaultValue={values.registerType}>
                <option value={RegisterType.OPEN}>Open to every user</option>
                <option value={RegisterType.PASSWORD}>Requires the contest password</option>
                <option value={RegisterType.PERMIT_REQUIRED}>Requires approval by an administrator</option>
                <option value={RegisterType.CLOSED}>Closed — administrators add participants</option>
              </select>
            </Field>
            <Field label="Contest password" hint="Only used with password registration.">
              <input
                name="registerPassword"
                defaultValue={values.registerPassword}
                maxLength={100}
                autoComplete="off"
              />
            </Field>
            <Field
              label="Scoreboard freeze (minutes before the end)"
              hint="0 disables freezing. A frozen board stays frozen after the contest; set this to 0 to publish the final standings.">
              <input type="number" name="freezeMin" min={0} defaultValue={Math.round(values.freezeSec / 60)} />
            </Field>
            <Field
              label="Submission cooldown (seconds)"
              hint="How long a participant must wait between two submissions while the contest runs. 0 for no wait; empty for the site's default. Administrators never wait.">
              <input
                type="number"
                name="submitCooldownSec"
                min={0}
                max={SUBMIT_COOLDOWN_MAX_SEC}
                placeholder="Site default"
                defaultValue={values.submitCooldownSec ?? ''}
              />
            </Field>
          </Grid>

          <Field
            label="Lab addresses"
            hint="One IP address or network per line, like 10.1.5.0/24. While the contest runs, its participants can use their accounts only from these addresses; administrators are never held back. Leave empty to allow anywhere.">
            <textarea
              className={css.monoInput}
              name="labNetworks"
              rows={2}
              placeholder="10.1.5.0/24"
              defaultValue={values.labNetworks}
              spellCheck={false}
            />
          </Field>

          <CheckGroup
            label="Allowed languages"
            hint="While the contest runs, participants can submit its problems only in the checked languages, from any page; submissions in other languages do not count on the scoreboard. With every box checked, any language is allowed, including ones added later.">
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
            label="Problems"
            hint={
              <>
                One per line, in scoreboard order: <code>&lt;tag&gt; &lt;problem id&gt; [hidden|readonly]</code>.
                Participants can read and submit these problems during the contest even while they are hidden from the
                public list. Write one tag on several lines to make variants: each participant gets one of them by their
                machine&apos;s number in the lab addresses (even and odd for two, and so on), so neighbours get
                different problems.
              </>
            }>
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
