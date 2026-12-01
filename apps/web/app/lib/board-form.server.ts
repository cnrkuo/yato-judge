import { m } from '~/paraglide/messages';
import { SITE_TIMEZONE } from './site.server';
import { parseLocalInput } from './time';

/** Reads the fields of `<BoardForm>` into a board create/update input. */
export function parseBoardForm(form: FormData) {
  const text = (name: string) => String(form.get(name) ?? '');
  const start = parseLocalInput(text('startAt'), SITE_TIMEZONE);
  if (!start.ok) return { ok: false as const, error: m.form_error_start({ error: start.error }) };
  const end = parseLocalInput(text('endAt'), SITE_TIMEZONE);
  if (!end.ok) return { ok: false as const, error: m.form_error_end({ error: end.error }) };
  const startAt = start.iso;
  const endAt = end.iso;

  // Users: ids separated by commas, spaces or new lines.
  const userIds = text('users')
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number);
  if (userIds.some((id) => !Number.isInteger(id) || id <= 0)) {
    return { ok: false as const, error: m.board_form_error_users() };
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
      return { ok: false as const, error: m.board_form_error_problems({ syntax: m.board_form_problems_syntax() }) };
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
      userIds,
      problems,
    },
  };
}
