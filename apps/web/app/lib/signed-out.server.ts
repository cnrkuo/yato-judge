import { redirect } from 'react-router';
import { localeCookie } from './locale.server';
import { endSession } from './session.server';

/** Sends a visitor whose session has ended home, with nothing of it left in the browser. */
export async function signedOutHome(): Promise<Response> {
  const headers = new Headers();
  headers.append('Set-Cookie', await endSession());
  // The next visitor of a shared computer follows their own browser.
  headers.append('Set-Cookie', localeCookie('auto'));
  return redirect('/', { headers });
}
