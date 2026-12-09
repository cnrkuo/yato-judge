import { configure } from 'arktype/config';

/**
 * Global ArkType settings. `arktype` copies them once, when it loads, and
 * ignores them when set later; so the package entry, and every module of the
 * package that imports `arktype`, imports this module first.
 * `index.test.ts` checks this.
 *
 * Keys a schema does not declare are removed. On inputs that discards
 * anything a client sends beyond the contract; on outputs it guarantees the
 * API cannot leak a column the contract does not list.
 */
configure({ onUndeclaredKey: 'delete' });
