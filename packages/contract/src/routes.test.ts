import { isContractProcedure } from '@orpc/contract';
import { describe, expect, it } from 'vitest';
import { contract } from './contract.js';
import { routes } from './routes.js';

const procedures = Object.entries(contract).flatMap(([namespace, group]) =>
  Object.entries(group).map(([name, procedure]) => ({ namespace, name, procedure })),
);

describe('routes', () => {
  it('leaves nothing out: every procedure is POST /<namespace>/<name>, in and out as plain JSON', () => {
    // A procedure with a method, path or structure of its own must be written out in routes.ts.
    const written = procedures.map(({ procedure }) => procedure['~orpc'].route);
    expect(written).toEqual(procedures.map(({ namespace, name }) => ({ path: `/${namespace}/${name}` })));
  });

  it('has every procedure of the contract, without its schemas', () => {
    const found = procedures.map(({ namespace, name }) => {
      const group = routes[namespace as keyof typeof routes] as Record<string, unknown>;
      return group[name];
    });
    expect(found.every((procedure) => isContractProcedure(procedure))).toBe(true);
    expect(JSON.stringify(found[0])).toBe('{"~orpc":{"route":{},"errorMap":{},"meta":{}}}');
  });
});
