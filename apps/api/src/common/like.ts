/**
 * A `LIKE`/`ILIKE` pattern matching `text` anywhere, literally: `%`, `_` and
 * `\` (Postgres's default escape character) lose their special meaning.
 */
export const likePattern = (text: string): string => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
