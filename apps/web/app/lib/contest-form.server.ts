import {
  ContestProblemState,
  ContestStyle,
  LANGUAGE_FAMILIES,
  RegisterType,
  SUBMIT_COOLDOWN_MAX_SEC,
} from '@yato/contract';
import { m } from '~/paraglide/messages';
import { parseLocalInput } from './local-time';
import { SITE_TIMEZONE } from './site.server';
import { formatNumber } from './time';

const STATE_WORDS: Record<string, ContestProblemState> = {
  normal: ContestProblemState.NORMAL,
  hidden: ContestProblemState.HIDDEN,
  readonly: ContestProblemState.READONLY,
};

export const stateWord = (state: ContestProblemState) =>
  Object.entries(STATE_WORDS).find(([, value]) => value === state)?.[0] ?? 'normal';

/** One problem per line: `<slot> <problem id> [hidden|readonly]`. */
function parseProblems(text: string) {
  const problems: { tag: string; problemId: number; state: ContestProblemState }[] = [];
  for (const line of text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)) {
    const [tag, id, word = 'normal', ...rest] = line.split(/\s+/);
    const problemId = Number(id);
    const state = STATE_WORDS[word.toLowerCase()];
    if (!tag || rest.length || !Number.isInteger(problemId) || problemId <= 0 || state === undefined) return null;
    problems.push({ tag, problemId, state });
  }
  return problems;
}

/** Reads the fields of `<ContestForm>` into a contest create/update input. */
export function parseContestForm(form: FormData) {
  const text = (name: string) => String(form.get(name) ?? '');
  const start = parseLocalInput(text('startAt'), SITE_TIMEZONE);
  if (!start.ok) return { ok: false as const, error: m.ui_parse_start({ message: start.error }) };
  const end = parseLocalInput(text('endAt'), SITE_TIMEZONE);
  if (!end.ok) return { ok: false as const, error: m.ui_parse_end({ message: end.error }) };
  const startAt = start.iso;
  const endAt = end.iso;

  const problems = parseProblems(text('problems'));
  if (!problems) {
    return {
      ok: false as const,
      error: m.contest_problems_error(),
    };
  }
  // One checkbox per language. Every one checked means any language, so
  // that new judge languages are allowed as well.
  const checked = form.getAll('languages');
  const languages = LANGUAGE_FAMILIES.map((family) => family.id).filter((id) => checked.includes(id));
  if (languages.length === 0) return { ok: false as const, error: m.contest_languages_error() };

  // Empty keeps the site's default; otherwise whole seconds.
  const cooldown = text('submitCooldownSec').trim();
  const submitCooldownSec = cooldown === '' ? null : Number(cooldown);
  if (
    submitCooldownSec !== null &&
    !(Number.isInteger(submitCooldownSec) && submitCooldownSec >= 0 && submitCooldownSec <= SUBMIT_COOLDOWN_MAX_SEC)
  ) {
    return {
      ok: false as const,
      error: m.contest_cooldown_error({ max: formatNumber(SUBMIT_COOLDOWN_MAX_SEC) }),
    };
  }

  const registerType = Object.values(RegisterType).find((type) => String(type) === text('registerType'));
  return {
    ok: true as const,
    value: {
      title: text('title'),
      description: text('description'),
      style: text('style') === ContestStyle.IOI ? ContestStyle.IOI : ContestStyle.ICPC,
      startAt,
      endAt,
      registerType: registerType ?? RegisterType.OPEN,
      registerPassword: text('registerPassword'),
      freezeSec: Math.round(Number(text('freezeMin')) * 60) || 0,
      penaltySec: Math.round(Number(text('penaltyMin')) * 60) || 0,
      languages: languages.length === LANGUAGE_FAMILIES.length ? [] : languages,
      cppReference: form.get('cppReference') === 'on',
      submitCooldownSec,
      problems,
    },
  };
}
