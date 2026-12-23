import { INTEGER_MAX, normalizeTag } from '@yato/contract';
import { m } from '~/paraglide/messages';

/** Positive integer route/query parameter, or a 404. */
export function idParam(value: string | undefined | null): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0 || id > INTEGER_MAX) throw new Response(m.ui_not_found(), { status: 404 });
  return id;
}

/** A user's profile address: users are addressed by username, never by id. */
export const userPath = (username: string) => `/users/${encodeURIComponent(username)}`;

/** Positive integer from a query string, or `undefined`. */
export function positive(value: string | null): number | undefined {
  const number = Number(value);
  return value !== null && Number.isInteger(number) && number > 0 && number <= INTEGER_MAX ? number : undefined;
}

/** Text from a query string, cut to the `max` characters the API takes; `undefined` when empty. */
export const textParam = (params: URLSearchParams, name: string, max: number): string | undefined =>
  params.get(name)?.trim().slice(0, max) || undefined;

export const PAGE_SIZES = [20, 50, 100];

/** `?page=` and `?size=` with safe fallbacks. */
export function paging(params: URLSearchParams, defaultSize = 50): { page: number; pageSize: number } {
  const size = positive(params.get('size'));
  return { page: positive(params.get('page')) ?? 1, pageSize: size && PAGE_SIZES.includes(size) ? size : defaultSize };
}

/** The Problems page's tag filter: each normalised `?tag=`, once. */
export const tagsParam = (params: URLSearchParams): string[] => [
  ...new Set(params.getAll('tag').map(normalizeTag).filter(Boolean)),
];

/** The query string for the same list with a `tags` filter instead, from its first page. */
export function withTags(params: URLSearchParams, tags: readonly string[]): string {
  const next = new URLSearchParams(params);
  next.delete('page');
  next.delete('tag');
  for (const tag of tags) next.append('tag', tag);
  return next.toString();
}
