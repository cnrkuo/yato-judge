import { AdminUsernameSchema, accepts } from '@yato/contract';
import { m } from '~/paraglide/messages';
import { parseLocalInput } from './local-time';
import { SITE_TIMEZONE } from './site.server';

/** Reads the fields of `<BoardForm>` into a board create/update input. */
export function parseBoardForm(form: FormData) {
  const text = (name: string) => String(form.get(name) ?? '');
  const start = parseLocalInput(text('startAt'), SITE_TIMEZONE);
  if (!start.ok) return { ok: false as const, error: m.ui_parse_start({ message: start.error }) };
  const end = parseLocalInput(text('endAt'), SITE_TIMEZONE);
  if (!end.ok) return { ok: false as const, error: m.ui_parse_end({ message: end.error }) };
  const startAt = start.iso;
  const endAt = end.iso;

  // Users: comma-, space- or newline-separated usernames.
  const usernames = text('users')
    .split(/[\s,]+/)
    .filter(Boolean);
  if (usernames.some((username) => !accepts(AdminUsernameSchema, username))) {
    return { ok: false as const, error: m.board_users_error() };
  }

  // Problems: one per line, `<problem id> [note]`.
  const problems: { problemId: number; note: string }[] = [];
  for (const line of text('problems')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)) {
    const [id = '', ...note] = line.split(/\s+/);
    const problemId = Number(id);
    if (!Number.isInteger(problemId) || problemId <= 0) {
      return { ok: false as const, error: m.board_problems_error() };
    }
    problems.push({ problemId, note: note.join(' ').slice(0, 100) });
  }

  return {
    ok: true as const,
    value: {
      title: text('title'),
      announce: text('announce'),
      startAt,
      endAt,
      allowJoin: form.get('allowJoin') === 'on',
      usernames: usernames.map((username) => username.toLowerCase()),
      problems,
    },
  };
}
