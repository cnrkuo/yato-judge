import { currentClientAddress } from '~/lib/client-address.server';
import { apiUrl, forwardingHeaders } from '~/lib/orpc';
import { getToken } from '~/lib/session.server';
import type { Route } from './+types/rpc';

/**
 * Same-origin gateway for the browser's oRPC client (TanStack Query).
 *
 * The browser cannot reach the API and must not hold the session token, so
 * it calls `/rpc/<namespace>/<procedure>` here. This route attaches the
 * token from the http-only cookie and the visitor's address and `User-Agent`
 * (cut if very long), and relays the rest unchanged; validation and
 * authorization still happen in the API.
 * Responses are passed on as they arrive, so event streams work like any
 * other call.
 */

/**
 * Sessions are managed by form actions; judges do not go through the site;
 * files are uploaded through the problem editor's and package importer's form
 * actions, the only requests that may carry bodies over a few MiB
 * (`lib/body-limit.server`).
 */
const BLOCKED = /^(auth\/|judge\/|problem\/(upload|importPackage))/;
const PROCEDURE = /^[A-Za-z]+\/[A-Za-z]+$/;

const refuse = (status: number, code: string, message: string) => Response.json({ code, status, message }, { status });

export async function action({ request, params }: Route.ActionArgs) {
  const procedure = params['*'] ?? '';
  if (!PROCEDURE.test(procedure) || BLOCKED.test(procedure)) return refuse(404, 'NOT_FOUND', 'No such procedure');

  // Defence in depth on top of the SameSite=Lax cookie: only this site's own
  // pages may drive the gateway.
  const origin = request.headers.get('Origin');
  if (origin && new URL(origin).host !== request.headers.get('Host')) {
    return refuse(403, 'FORBIDDEN', 'Cross-origin calls are not allowed');
  }

  const token = await getToken(request);
  const headers = new Headers({ 'Content-Type': request.headers.get('Content-Type') ?? 'application/json' });
  if (token) headers.set('Authorization', `Bearer ${token}`);
  // The API believes X-Forwarded-For from this server: send the address the
  // server resolved, never the one the browser sent.
  const visitor = { clientAddress: currentClientAddress(), userAgent: request.headers.get('User-Agent') ?? undefined };
  for (const [name, value] of Object.entries(forwardingHeaders(visitor))) headers.set(name, value);

  const upstream = await fetch(`${apiUrl()}/${procedure}`, {
    method: 'POST',
    headers,
    body: request.body,
    // Required by fetch when the body is a stream.
    duplex: 'half',
    // A browser that goes away takes its upstream call with it — what ends
    // an event stream (`submission.watch`) nobody reads any more.
    signal: request.signal,
  } as RequestInit);

  const relayed = new Headers({ 'Cache-Control': 'no-store' });
  for (const name of ['Content-Type', 'Content-Disposition']) {
    const value = upstream.headers.get(name);
    if (value) relayed.set(name, value);
  }
  return new Response(upstream.body, { status: upstream.status, headers: relayed });
}

export const loader = () => refuse(405, 'METHOD_NOT_ALLOWED', 'Use POST');
