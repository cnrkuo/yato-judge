// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { type ReactNode, use } from 'react';
import { createRoutesStub, UNSAFE_FrameworkContext as FrameworkContext, Link, useSearchParams } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import '~/testing/render';
import { usePagePreload } from './page-preload';

afterEach(() => vi.unstubAllGlobals());

/** The files of the page that `<name>` stands for: React asks for each file once, so every test has other names. */
const files = (name: string) => [`/assets/${name}.js`, `/assets/${name}-code.js`, `/assets/${name}-copy.js`];

/** Gives the route `page` its files. `loaded` says that it has been open before. */
function Files({ name, loaded, children }: { name: string; loaded: boolean; children: ReactNode }) {
  const framework = use(FrameworkContext);
  const page = framework?.manifest.routes.page;
  if (!framework || !page) throw new Error('no such route');
  const [module = '', ...imports] = files(name);
  const manifest = { ...framework.manifest, routes: { page: { ...page, module, imports } } };
  const routeModules = loaded ? framework.routeModules : {};
  return <FrameworkContext value={{ ...framework, manifest, routeModules }}>{children}</FrameworkContext>;
}

function Links() {
  usePagePreload();
  return (
    <>
      <Link to="/page/1?tab=2">
        <strong>Inside</strong>
      </Link>
      <a href="https://elsewhere.test/page/1">Elsewhere</a>
      <Link to="/unknown">Unknown</Link>
      <p>Text</p>
    </>
  );
}

function Home() {
  const [params] = useSearchParams();
  return (
    <Files name={params.get('files') ?? ''} loaded={params.has('loaded')}>
      <Links />
    </Files>
  );
}

const Site = createRoutesStub([
  { id: 'home', path: '/', Component: Home },
  { id: 'page', path: '/page/:id', Component: () => null },
]);

async function renderLinks(search: string) {
  render(<Site initialEntries={[`/?files=${search}`]} />);
  await act(() => screen.findByText('Inside'));
}

/** What the page has asked the browser to fetch early. */
const preloaded = () =>
  [...document.querySelectorAll('link[rel="modulepreload"]')].map((link) => link.getAttribute('href'));

it('fetches the script of a page and all it imports once the pointer is on a link to it', async () => {
  await renderLinks('pointed');
  const before = preloaded();
  fireEvent.pointerOver(screen.getByText('Inside'));
  expect([before, preloaded()]).toEqual([[], files('pointed')]);
});

it('fetches them when the focus reaches the link', async () => {
  await renderLinks('focused');
  act(() => screen.getByRole('link', { name: 'Inside' }).focus());
  expect(preloaded()).toEqual(expect.arrayContaining(files('focused')));
});

it.each(['Text', 'Elsewhere', 'Unknown'])('fetches nothing for what is no page of this site: %s', async (text) => {
  await renderLinks(`not-${text}`);
  const before = preloaded();
  fireEvent.pointerOver(screen.getByText(text));
  expect(preloaded()).toEqual(before);
});

it('fetches nothing for a page that has been open before', async () => {
  await renderLinks('visited&loaded');
  const before = preloaded();
  fireEvent.pointerOver(screen.getByText('Inside'));
  expect(preloaded()).toEqual(before);
});

/** Fails the loading of what `selector` finds, and gives the addresses that the page then asks for itself. */
function failToLoad(selector: string) {
  const ask = vi.fn((_url: string) => Promise.reject(new TypeError('offline')));
  vi.stubGlobal('fetch', ask);
  const element = document.querySelector(selector);
  if (!element) throw new Error(`nothing matches ${selector}`);
  fireEvent.error(element);
  return ask.mock.calls.map(([url]) => new URL(url).pathname);
}

it('asks in another way for a script that did not come, so that Safari forgets it failed', async () => {
  await renderLinks('lost');
  fireEvent.pointerOver(screen.getByText('Inside'));
  const [script = ''] = files('lost');
  expect(failToLoad(`link[href="${script}"]`)).toEqual([script]);
});

it.each(['<img src="/avatar.png">', '<link rel="stylesheet" href="/theme.css">'])(
  'does not ask again for anything else that did not come: %s',
  async (html) => {
    await renderLinks('other');
    document.body.insertAdjacentHTML('beforeend', html);
    expect(failToLoad('body > :last-child')).toEqual([]);
  },
);
