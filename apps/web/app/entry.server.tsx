import { PassThrough } from 'node:stream';

import { createReadableStreamFromReadable } from '@react-router/node';
import { isbot } from 'isbot';
import type { RenderToPipeableStreamOptions } from 'react-dom/server';
import { renderToPipeableStream } from 'react-dom/server';
import type { EntryContext, RouterContextProvider } from 'react-router';
import { ServerRouter } from 'react-router';
import { hasErrorPage, reasonOf } from './components/error-page';
import { currentNonce } from './lib/csp.server';
import { setDocumentCacheControl } from './lib/document-cache-control.server';
import { problem } from './lib/problem-details.server';

export const streamTimeout = 5_000;

export default function handleRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  routerContext: EntryContext,
  _loadContext: RouterContextProvider,
) {
  // react-router-hono-server's public-file cache wrapper gives any path that
  // looks like a file a public one-hour cache, even when the path falls through
  // to a rendered page (usernames may contain dots); the header keeps it off.
  setDocumentCacheControl(responseHeaders);

  const { errors } = routerContext.staticHandlerContext;
  if (errors && !hasErrorPage(responseStatusCode)) {
    return problem(request, responseStatusCode, reasonOf(Object.values(errors)[0]), responseHeaders);
  }

  // https://httpwg.org/specs/rfc9110.html#HEAD
  if (request.method.toUpperCase() === 'HEAD') {
    return new Response(null, {
      status: responseStatusCode,
      headers: responseHeaders,
    });
  }

  // Made by the securityHeaders middleware, which put the same value in the
  // Content-Security-Policy header. React must stamp it on its own inline
  // scripts, and ServerRouter on the ones React Router writes, or the browser
  // refuses them.
  const nonce = currentNonce();

  const { promise, resolve, reject } = Promise.withResolvers<Response>();
  let shellRendered = false;
  const userAgent = request.headers.get('user-agent');

  const readyOption: keyof RenderToPipeableStreamOptions =
    (userAgent && isbot(userAgent)) || routerContext.isSpaMode ? 'onAllReady' : 'onShellReady';

  let timeoutId: NodeJS.Timeout | undefined = setTimeout(() => abort(), streamTimeout + 1000);

  const { pipe, abort } = renderToPipeableStream(
    <ServerRouter context={routerContext} url={request.url} nonce={nonce} />,
    {
      nonce,
      [readyOption]() {
        shellRendered = true;
        const body = new PassThrough({
          final(callback) {
            clearTimeout(timeoutId);
            timeoutId = undefined;
            callback();
          },
        });
        const stream = createReadableStreamFromReadable(body);

        responseHeaders.set('Content-Type', 'text/html');

        pipe(body);

        resolve(
          new Response(stream, {
            headers: responseHeaders,
            status: responseStatusCode,
          }),
        );
      },
      onShellError(error: unknown) {
        reject(error);
      },
      onError(error: unknown) {
        responseStatusCode = 500;
        if (shellRendered) {
          console.error(error);
        }
      },
    },
  );

  return promise;
}
