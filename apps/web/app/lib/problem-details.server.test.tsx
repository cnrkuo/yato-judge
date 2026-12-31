import { Hono } from 'hono';
import { createRequestHandler, data, Outlet, type ServerBuild, useActionData, useRouteError } from 'react-router';
import { describe, expect, it } from 'vitest';
import { ErrorPage } from '~/components/error-page';
import * as entry from '~/entry.server';
import { problemDetails } from './problem-details.server';

type RouteModule = NonNullable<ServerBuild['routes'][string]>['module'];

const Page = () => <p>A page</p>;
const Form = () => <p>{useActionData<string>()}</p>;
const Failed = () => <ErrorPage error={useRouteError()} />;

/** What a site answers whose only route is `/page`, from React Router's request handler to the middleware. */
async function ask(page: Partial<RouteModule>, init?: RequestInit, path = '/page') {
  const modules = { root: { default: Outlet, ErrorBoundary: Failed }, page };
  const route = (id: keyof typeof modules, place: object) => ({ id, ...place, module: modules[id] });
  const asset = (id: keyof typeof modules, place: object) => ({
    id,
    ...place,
    module: `/${id}.js`,
    imports: [],
    css: [],
  });
  const places = { root: { path: '' }, page: { path: 'page', parentId: 'root' } };
  const build = {
    entry: { module: entry },
    routes: { root: route('root', places.root), page: route('page', places.page) },
    assets: {
      entry: { module: '/entry.js', imports: [] },
      routes: { root: asset('root', places.root), page: asset('page', places.page) },
      url: '/manifest.js',
      version: '1',
    },
    publicPath: '/',
    assetsBuildDirectory: '',
    future: {},
    ssr: true,
    isSpaMode: false,
    prerender: [],
    routeDiscovery: { mode: 'initial', manifestPath: '/__manifest' },
  } as unknown as ServerBuild;
  const reactRouter = createRequestHandler(build, 'test');

  const app = new Hono();
  app.use(problemDetails());
  app.post('/rpc/*', (c) => c.json({ json: { code: 'BAD_REQUEST' } }, 400));
  app.post('/upload.data', (c) => c.text('The limit is 2 MB', 413));
  app.all('*', (c) => reactRouter(c.req.raw));
  return app.request(`http://judge.test${path}`, init);
}

/** A loader that answers with `status`, for `reason`. */
const refuse = (status: number, reason: unknown = null) => ({
  default: Page,
  loader: () => {
    throw data(reason, { status });
  },
});

const contentType = (response: Response) => response.headers.get('Content-Type');

describe('an error without a page of its own', () => {
  it('is answered with problem details: the status, its official name and the reason', async () => {
    const response = await ask(refuse(400, 'page must be positive (was 0)'));
    expect([response.status, contentType(response)]).toEqual([400, 'application/problem+json']);
    expect(await response.json()).toStrictEqual({
      type: 'about:blank',
      title: 'Bad Request',
      status: 400,
      detail: 'page must be positive (was 0)',
    });
  });

  it.each([
    ['gave no reason', null],
    ['names a machine that failed', 'connect ECONNREFUSED 10.0.0.3:5432'],
  ])('has no detail when the server %s', async (_what, reason) => {
    const response = await ask(refuse(503, reason));
    expect(await response.json()).toStrictEqual({ type: 'about:blank', title: 'Service Unavailable', status: 503 });
  });

  it('has no detail when a page refuses without a word', async () => {
    const response = await ask({
      default: Page,
      loader: () => {
        throw new Response(null, { status: 400 });
      },
    });
    expect(await response.json()).toStrictEqual({ type: 'about:blank', title: 'Bad Request', status: 400 });
  });

  it('says how a page can be asked for that takes no forms', async () => {
    const response = await ask({ default: Page }, { method: 'POST' });
    expect([response.status, response.headers.get('Allow')]).toEqual([405, 'GET, HEAD']);
    expect(await response.json()).toStrictEqual({ type: 'about:blank', title: 'Method Not Allowed', status: 405 });
  });

  it('says so when no page at all takes a method', async () => {
    const response = await ask({ default: Page, action: () => null }, { method: 'PROPFIND' });
    expect([response.status, response.headers.get('Allow')]).toEqual([501, null]);
    expect(await response.json()).toStrictEqual({ type: 'about:blank', title: 'Not Implemented', status: 501 });
  });

  it('is answered the same way when React Router refuses a form from another site by itself', async () => {
    const response = await ask(
      { default: Page, action: () => null },
      { method: 'POST', headers: { Origin: 'https://elsewhere.test' } },
    );
    expect([response.status, contentType(response)]).toEqual([400, 'application/problem+json']);
    expect(await response.json()).toStrictEqual({ type: 'about:blank', title: 'Bad Request', status: 400 });
  });

  it('is answered the same way for a download', async () => {
    const response = await ask({ loader: refuse(400).loader });
    expect([response.status, contentType(response)]).toEqual([400, 'application/problem+json']);
  });

  it.each([
    ['of a page', {}],
    ['that React Router gives by itself', { Origin: 'https://elsewhere.test' }],
  ])('is kept out of caches, also an answer %s', async (_what, headers) => {
    const response = await ask({ default: Page }, { method: 'POST', headers });
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  });
});

describe('problem details', () => {
  it.each([403, 404, 409, 413, 429, 500])('do not take the place of the page for a %i', async (status) => {
    const response = await ask(refuse(status));
    expect([response.status, contentType(response)]).toEqual([status, 'text/html']);
    expect(await response.text()).toContain(`A cat acting out HTTP status ${status}`);
  });

  it('do not take the place of a page that says what is wrong with a form', async () => {
    const response = await ask(
      { default: Form, action: () => data('The name is too short', { status: 400 }) },
      { method: 'POST' },
    );
    expect([response.status, contentType(response)]).toEqual([400, 'text/html']);
    expect(await response.text()).toContain('The name is too short');
  });

  it("do not take the place of page data, which only React Router's script can read", async () => {
    const response = await ask(refuse(400), {}, '/page.data');
    expect([response.status, contentType(response)]).toEqual([400, 'text/x-script']);
  });

  it('do not take the place of the answer to an API call', async () => {
    const response = await ask({}, { method: 'POST' }, '/rpc/problem/list');
    expect(await response.json()).toEqual({ json: { code: 'BAD_REQUEST' } });
  });

  it('do not take the place of the reason that the page for a 413 shows', async () => {
    const response = await ask({}, { method: 'POST' }, '/upload.data');
    expect(await response.text()).toBe('The limit is 2 MB');
  });

  it('do not take the place of a page without an error', async () => {
    const response = await ask({ default: Page });
    expect([response.status, contentType(response)]).toEqual([200, 'text/html']);
  });
});
