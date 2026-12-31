import {
  ContestStyle,
  LANGUAGE_FAMILIES,
  type LanguageFamily,
  RegisterType,
  SUBMIT_COOLDOWN_MAX_SEC,
} from '@yato/contract';
import { useState } from 'react';
import { Form, useNavigation } from 'react-router';
import { addProblemLine } from '~/lib/contest-problems';
import { isoToLocalInput } from '~/lib/local-time';
import { rich } from '~/lib/rich';
import { m } from '~/paraglide/messages';
import {
  Button,
  Card,
  CheckField,
  CheckGroup,
  Control,
  css,
  Field,
  Fieldset,
  FormFooter,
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
  languages: LanguageFamily[];
  /** Whether participants may read the C++ reference while the contest runs. */
  cppReference: boolean;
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
          <Field label={m.ui_title()}>
            <input name="title" defaultValue={values.title} maxLength={200} required />
          </Field>
          <Fieldset label={m.contest_description()} hint={m.contest_description_hint()}>
            <MarkdownInput
              name="description"
              label={m.contest_description()}
              rows={6}
              defaultValue={values.description}
            />
          </Fieldset>

          <Grid columns={2}>
            <Field label={m.contest_starts()} hint={m.ui_times_in_zone({ timeZone })}>
              <input
                type="datetime-local"
                name="startAt"
                defaultValue={isoToLocalInput(values.startAt, timeZone)}
                required
              />
            </Field>
            <Field label={m.contest_ends()}>
              <input
                type="datetime-local"
                name="endAt"
                defaultValue={isoToLocalInput(values.endAt, timeZone)}
                required
              />
            </Field>
            <Field label={m.contest_rules()}>
              <select name="style" defaultValue={values.style}>
                <option value={ContestStyle.ICPC}>{m.contest_style_icpc()}</option>
                <option value={ContestStyle.IOI}>{m.contest_style_ioi()}</option>
              </select>
            </Field>
            <Field label={m.contest_penalty()} hint={m.contest_penalty_hint()}>
              <input
                type="number"
                name="penaltyMin"
                min={0}
                max={1440}
                defaultValue={Math.round(values.penaltySec / 60)}
              />
            </Field>
            <Field label={m.contest_registration()}>
              <select name="registerType" defaultValue={values.registerType}>
                <option value={RegisterType.OPEN}>{m.contest_register_open()}</option>
                <option value={RegisterType.PASSWORD}>{m.contest_register_password()}</option>
                <option value={RegisterType.PERMIT_REQUIRED}>{m.contest_register_permit()}</option>
                <option value={RegisterType.CLOSED}>{m.contest_register_closed()}</option>
              </select>
            </Field>
            <Field label={m.contest_password()} hint={m.contest_password_hint()}>
              <input
                name="registerPassword"
                defaultValue={values.registerPassword}
                maxLength={100}
                autoComplete="off"
              />
            </Field>
            <Field label={m.contest_freeze()} hint={m.contest_freeze_hint()}>
              <input type="number" name="freezeMin" min={0} defaultValue={Math.round(values.freezeSec / 60)} />
            </Field>
            <Field label={m.contest_cooldown()} hint={m.contest_cooldown_hint()}>
              <input
                type="number"
                name="submitCooldownSec"
                min={0}
                max={SUBMIT_COOLDOWN_MAX_SEC}
                placeholder={m.contest_cooldown_default()}
                defaultValue={values.submitCooldownSec ?? ''}
              />
            </Field>
          </Grid>

          <CheckGroup label={m.contest_languages()} hint={m.contest_languages_hint()}>
            <Grid columns={2}>
              {LANGUAGE_FAMILIES.map((family) => (
                <CheckField
                  key={family.id}
                  name="languages"
                  value={family.id}
                  label={family.name}
                  defaultChecked={values.languages.length === 0 || values.languages.includes(family.id)}
                />
              ))}
            </Grid>
          </CheckGroup>

          <CheckField
            name="cppReference"
            defaultChecked={values.cppReference}
            label={m.contest_cpp_reference()}
            hint={m.contest_cpp_reference_hint()}
          />

          <Fieldset
            label={m.contest_problems()}
            hint={rich((inputs) => m.contest_problems_hint(inputs), {
              format: <code>&lt;slot&gt; &lt;problem id&gt; [hidden|readonly]</code>,
            })}>
            <Stack gap="sm">
              <ProblemSearch
                text={problems}
                onAdd={(slot, problemId) => setProblems((text) => addProblemLine(text, slot, problemId))}
              />
              <Control>
                <textarea
                  className={css.monoInput}
                  name="problems"
                  aria-label={m.contest_problems_aria()}
                  rows={6}
                  placeholder={'A 12\nB 15\nC 9 readonly'}
                  value={problems}
                  onChange={(event) => setProblems(event.target.value)}
                />
              </Control>
            </Stack>
          </Fieldset>
        </Stack>
        <FormFooter sticky>
          <Button busy={busy}>{submitLabel}</Button>
        </FormFooter>
      </Form>
    </Card>
  );
}
