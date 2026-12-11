export interface Edit {
  find: string;
  replace: string;
}

export function applyEdits(
  text: string,
  edits: readonly Edit[],
): { text: string; rejected: { edit: Edit; reason: 'missing' | 'ambiguous' }[] } {
  let current = text;
  const rejected: { edit: Edit; reason: 'missing' | 'ambiguous' }[] = [];

  for (const edit of edits) {
    const first = current.indexOf(edit.find);
    const second = first === -1 ? -1 : current.indexOf(edit.find, first + 1);

    if (first === -1 || edit.find.length === 0) {
      rejected.push({ edit, reason: edit.find.length === 0 ? 'ambiguous' : 'missing' });
      continue;
    }
    if (second !== -1) {
      rejected.push({ edit, reason: 'ambiguous' });
      continue;
    }

    current = current.slice(0, first) + edit.replace + current.slice(first + edit.find.length);
  }

  return { text: current, rejected };
}
