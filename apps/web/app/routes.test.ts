import type { RouteConfigEntry } from '@react-router/dev/routes';
import { matchRoutes, type RouteObject } from 'react-router';
import { describe, expect, it } from 'vitest';
import routes from './routes';

/** The route table as the router reads it, each route named after its module. */
const table = (entries: RouteConfigEntry[]): RouteObject[] =>
  entries.map(({ file, path, index, children }) =>
    index ? { id: file, path, index } : { id: file, path, children: children && table(children) },
  );

/** The modules that answer for an address, from the outside in. */
const modulesOf = (address: string) => matchRoutes(table(routes), address)?.map(({ route }) => route.id);

describe('the route table', () => {
  it.each([
    ['/', 'routes/home.tsx'],
    ['/problems/3', 'routes/problem.tsx'],
    ['/nope', 'routes/not-found.tsx'],
    ['/problems/3/nope/deeper', 'routes/not-found.tsx'],
  ])('answers %s with %s, inside the route whose error page keeps the header and footer', (address, page) => {
    expect(modulesOf(address)).toEqual(['routes/error-boundary.tsx', page]);
  });
});
