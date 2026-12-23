import { redirectDocument } from 'react-router';
import { api, load } from '~/lib/api.server';
import { REFERENCE_HOME } from '~/lib/cpp-reference';
import { referenceFile } from '~/lib/cpp-reference.server';
import { m } from '~/paraglide/messages';
import type { Route } from './+types/cpp-reference';

/**
 * Answers for the C++ reference when `serveReference` sent no file: with the
 * login page, the reason the book is closed, or Not found. The book's pages
 * are not part of the app, so one reached from inside it, as after logging
 * in, is opened by the browser itself.
 */
export async function loader({ request, url }: Route.LoaderArgs) {
  await load(request, (o) => api.contest.checkReferenceAccess(undefined, o));
  if (url.pathname === '/reference') throw redirectDocument(REFERENCE_HOME);
  if (await referenceFile(url.pathname)) throw redirectDocument(url.pathname);
  throw new Response(m.ui_not_found(), { status: 404 });
}

/** Never rendered. Without a component, React Router would answer with bare data instead of the error page. */
export default function CppReference() {
  return null;
}
