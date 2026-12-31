import { getConnInfo } from '@hono/node-server/conninfo';
import { UserLevel } from '@yato/contract';
import { Hono } from 'hono';
import { compress } from 'hono/compress';
import { RegExpRouter } from 'hono/router/reg-exp-router';
import { trimTrailingSlash } from 'hono/trailing-slash';
import { createHonoServer } from 'react-router-hono-server/node';
import { api, as } from './lib/api.server';
import { keepForever } from './lib/asset-cache.server';
import { limitRequestBodies } from './lib/body-limit.server';
import { clientAddress, trusted, withClientAddress } from './lib/client-address.server';
import { serveReference } from './lib/cpp-reference.server';
import { withLocale } from './lib/locale.server';
import { problemDetails } from './lib/problem-details.server';
import { securityHeaders } from './lib/security-headers.server';

const MiB = 1024 * 1024;

/** Whether the request comes from an administrator, who may upload testdata and attachments. */
async function isAdministrator(request: Request): Promise<boolean> {
  const user = await api.auth.me(undefined, await as(request)).catch(() => null);
  return (user?.level ?? UserLevel.GUEST) >= UserLevel.ADMIN;
}

const app = new Hono({
  strict: true,
  router: new RegExpRouter(),
});
app.use(trimTrailingSlash({ alwaysRedirect: true }));

export default await createHonoServer({
  app,
  // The build leaves compressed copies next to the files (react-router.config.ts).
  serveStaticOptions: { clientAssets: { precompressed: true }, publicAssets: { precompressed: true } },
  beforeAll(server) {
    // First, so that every API call for the request, including the body
    // limit's, carries the visitor's address: the API limits logins by it.
    server.use((c, next) =>
      withClientAddress(clientAddress(getConnInfo(c).remote.address, c.req.header('X-Forwarded-For')), next),
    );
    // Each request is served in one language, chosen by the user or the browser.
    server.use((c, next) => withLocale(c.req.raw, next));
    // Around everything after it, so every page, file and redirect gets the
    // security headers.
    server.use(securityHeaders());
    server.use(problemDetails());
    // Next, so nothing reads an oversized body. 2 MiB covers every form and
    // API call outside the problem editor: the largest, a submission of up
    // to 100 000 characters, is under 1 MiB even URL-encoded.
    server.use(
      limitRequestBodies({
        defaultBytes: 2 * MiB,
        uploadBytes: Number(process.env.MAX_UPLOAD_MB ?? 256) * MiB,
        mayUpload: isAdministrator,
      }),
    );
    // Pages; most files are compressed already, and pass through as they are.
    server.use(compress());
    server.use('/assets/*', keepForever());
    // Behind a TLS proxy the socket is plain HTTP; give the request the
    // scheme the proxy reports, so React Router's Origin check passes.
    server.use(async (c, next) => {
      const proto = c.req.header('X-Forwarded-Proto')?.split(',')[0]?.trim();
      if (proto === 'https' && c.req.url.startsWith('http:') && trusted(getConnInfo(c).remote.address)) {
        c.req.raw = new Request(c.req.url.replace(/^http:/, 'https:'), c.req.raw);
      }

      await next();
    });
    // Last: its files get the security headers and ask the API as the visitor.
    server.get('/reference/*', serveReference());
  },
});
