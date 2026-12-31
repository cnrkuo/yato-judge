import type { Contract } from './contract.js';

/**
 * The contract as a client needs it: where each procedure is, without its
 * schemas. A browser that imports `contract` would download ArkType and build
 * every schema before the page works, to check nothing: the API validates
 * what it receives, and the schemas' types are all a caller needs.
 *
 * Every procedure is `POST /<namespace>/<name>`, which is what oRPC takes for
 * a procedure that states no route. So any name leads to the same empty one,
 * and there is no list to keep in step. `routes.test.ts` holds the contract
 * to that rule.
 */
const procedure = { '~orpc': { route: {}, errorMap: {}, meta: {} } };
const namespace = new Proxy({}, { get: () => procedure });
export const routes = new Proxy({}, { get: () => namespace }) as Contract;
