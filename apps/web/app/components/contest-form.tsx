import {
  ContestStyle,
  LANGUAGE_LABEL,
  LANGUAGES,
  type Language,
  RegisterType,
  SUBMIT_COOLDOWN_MAX_SEC,
} from '@yato/contract';
import { useState } from 'react';
import { Form, useNavigation } from 'react-router';
import { addProblemLine } from '~/lib/contest-problems';
import { isoToLocalInput } from '~/lib/time';
import {
  Button,
  Card,
  CheckField,
  CheckGroup,
  Control,
  css,
  Field,
  Fieldset,
  Grid,
  Notice,
  Stack,
  useRoot,
} from '~/ui';
import { MarkdownInput } from '~/ui/code';
import { ProblemSearch } from './problem-search';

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
  const [problems, setProblems] = useState(values.problems);
  return (
    <Card>
      <Form method="post">
        <Stack>
          <Notice result={result} />
          <Field label="Title">
            <input name="title" defaultValue={values.title} maxLength={200} required />
          </Field>
          <Fieldset label="Description" hint="Markdown; shown on the contest page to everyone.">
            <MarkdownInput name="description" label="Description" rows={6} defaultValue={values.description} />
          </Fieldset>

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
              hint="0 leaves the board open until the contest ends. A frozen board stays frozen afterwards, and others cannot see results from the frozen period anywhere; set this to 0 to publish the final standings.">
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

          <CheckGroup
            label="Allowed languages"
            hint="While the contest runs, participants can submit only in the checked languages, from any page; other submissions do not count on the scoreboard. With every box checked, any language is allowed, including ones added later.">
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

          <Fieldset
            label="Problems"
            hint={
              <>
                One per line, in scoreboard order: <code>&lt;slot&gt; &lt;problem id&gt; [hidden|readonly]</code>, or
                pick a slot and search above. Participants can read and submit these problems during the contest, even
                while they are hidden from the public list; once it ends, hidden ones close to them again. Writing one
                slot on several lines makes variants: each participant gets one, chosen by the last number of their
                allowed IP address (even and odd for two), so neighbours get different problems. With nothing typed, the
                search suggests problems sharing tags with this slot's.
              </>
            }>
            <Stack gap="sm">
              <ProblemSearch
                text={problems}
                onAdd={(slot, problemId) => setProblems((text) => addProblemLine(text, slot, problemId))}
              />
              <Control>
                <textarea
                  className={css.monoInput}
                  name="problems"
                  aria-label="Problems, one per line"
                  rows={6}
                  placeholder={'A 12\nB 15\nC 9 readonly'}
                  value={problems}
                  onChange={(event) => setProblems(event.target.value)}
                />
              </Control>
            </Stack>
          </Fieldset>
          <div>
            <Button busy={busy}>{submitLabel}</Button>
          </div>
        </Stack>
      </Form>
    </Card>
  );
}
