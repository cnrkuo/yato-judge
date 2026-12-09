import { configure } from 'arktype/config';

/**
 * Global ArkType settings. They are fixed when the first Type is created, so
 * the package entry, and every module of the package that imports `arktype`,
 * imports this module first. `index.test.ts` checks this. The build, which
 * precompiles the schemas, reads it too (`ark.json`).
 *
 * Keys a schema does not declare are removed. On inputs that discards
 * anything a client sends beyond the contract; on outputs it guarantees the
 * API cannot leak a column the contract does not list.
 */
configure({ onUndeclaredKey: 'delete' });
