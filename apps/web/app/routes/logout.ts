import { redirect } from 'react-router';
import { api, submit } from '~/lib/api.server';
import { localeCookie } from '~/lib/locale.server';
import { endSession } from '~/lib/session.server';
import type { Route } from './+types/logout';

export async function action({ request }: Route.ActionArgs) {
  // Revoke the token server-side, then drop the cookie either way.
  await submit(request, (o) => api.auth.logout(undefined, o));
  // The next visitor of a shared computer follows their own browser.
  const headers = new Headers();
  headers.append('Set-Cookie', await endSession());
  headers.append('Set-Cookie', localeCookie('auto'));
  return redirect('/', { headers });
}

export const loader = () => redirect('/');
