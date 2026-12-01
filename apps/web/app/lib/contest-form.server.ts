import {
  ContestProblemState,
  ContestStyle,
  LANGUAGES,
  parseNetwork,
  RegisterType,
  SUBMIT_COOLDOWN_MAX_SEC,
} from '@yato/contract';
import { SITE_TIMEZONE } from './site.server';
import { parseLocalInput } from './time';

const STATE_WORDS: Record<string, ContestProblemState> = {
  normal: ContestProblemState.NORMAL,
  hidden: ContestProblemState.HIDDEN,
  readonly: ContestProblemState.READONLY,
};

export const stateWord = (state: ContestProblemState) =>
  Object.entries(STATE_WORDS).find(([, value]) => value === state)?.[0] ?? 'normal';

/** One problem per line: `<tag> <problem id> [hidden|readonly]`. */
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
  if (!start.ok) return { ok: false as const, error: `Start: ${start.error}` };
  const end = parseLocalInput(text('endAt'), SITE_TIMEZONE);
  if (!end.ok) return { ok: false as const, error: `End: ${end.error}` };
  const startAt = start.iso;
  const endAt = end.iso;

  const problems = parseProblems(text('problems'));
  if (!problems) {
    return {
      ok: false as const,
      error: 'Problems must be written one per line as "<tag> <problem id> [hidden|readonly]"',
    };
  }
  // One checkbox per language. Every one checked means any language, so
  // that languages added to the judge later are allowed as well.
  const checked = form.getAll('languages');
  const languages = LANGUAGES.filter((language) => checked.includes(language));
  if (languages.length === 0) return { ok: false as const, error: 'Allow at least one language' };

  // Empty keeps the site's default; otherwise whole seconds.
  const cooldown = text('submitCooldownSec').trim();
  const submitCooldownSec = cooldown === '' ? null : Number(cooldown);
  if (
    submitCooldownSec !== null &&
    !(Number.isInteger(submitCooldownSec) && submitCooldownSec >= 0 && submitCooldownSec <= SUBMIT_COOLDOWN_MAX_SEC)
  ) {
    return {
      ok: false as const,
      error: `Submission cooldown must be a whole number of seconds from 0 to ${SUBMIT_COOLDOWN_MAX_SEC}, or empty for the site's default`,
    };
  }

  // Lab addresses: one address or network per line, stored in normal form.
  const labNetworks: string[] = [];
  for (const line of text('labNetworks')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)) {
    const network = parseNetwork(line);
    if (!network) {
      return {
        ok: false as const,
        error: `Lab addresses: "${line}" is not an IP address or network, like 10.1.5.0/24`,
      };
    }
    if (!labNetworks.includes(network.cidr)) labNetworks.push(network.cidr);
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
      languages: languages.length === LANGUAGES.length ? [] : languages,
      submitCooldownSec,
      labNetworks,
      problems,
    },
  };
}
