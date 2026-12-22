import { redirect } from 'react-router';
import { api, submit } from '~/lib/api.server';
import { signedOutHome } from '~/lib/signed-out.server';
import type { Route } from './+types/logout';

export async function action({ request }: Route.ActionArgs) {
  // Revoke the token server-side, then drop the cookie either way.
  await submit(request, (o) => api.auth.logout(undefined, o));
  return signedOutHome();
}

export const loader = () => redirect('/');
