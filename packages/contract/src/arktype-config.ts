import { configure } from 'arktype/config';

/**
 * A deep copy of plain data. What is not data, such as an uploaded file, is
 * kept as it is.
 *
 * ArkType copies each value before it removes keys from it. Its own function
 * also handles getters and cycles, which nothing here has, and takes sixteen
 * times as long: a quarter of the API's work for a large scoreboard.
 */
function copy<Value>(value: Value): Value {
  if (typeof value !== 'object' || value === null) return value;
  if (Array.isArray(value)) return value.map(copy) as Value;
  const prototype = Object.getPrototypeOf(value);
  const plain = prototype === Object.prototype;
  if (!plain && Object.prototype.toString.call(value) !== '[object Object]') return value;
  // Spread first: it makes a sent `__proto__` a key like any other, where assigning would change the prototype.
  const copied = { ...value } as Record<string, unknown>;
  for (const key of Object.keys(copied)) copied[key] = copy(copied[key]);
  return plain ? (copied as Value) : Object.setPrototypeOf(copied, prototype);
}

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
configure({ onUndeclaredKey: 'delete', clone: copy });
