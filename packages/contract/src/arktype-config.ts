import { configure } from 'arktype/config';

/**
 * Global ArkType settings. This module must be imported before `arktype`
 * itself, so every module of the package that imports `arktype`, and the
 * package entry, imports it first. `arktype` copies the settings once, when
 * it loads; set later, they are ignored. `index.test.ts` checks this.
 *
 * Keys a schema does not declare are removed. On inputs that discards
 * anything a client sends beyond the contract; on outputs it guarantees the
 * API cannot leak a column the contract does not list.
 */
configure({ onUndeclaredKey: 'delete' });
