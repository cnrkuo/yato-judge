import { createElement, Fragment, type ReactNode } from 'react';

/** Private-use character: cannot appear in a translation by accident. */
const MARK = '\u{E000}';

/**
 * A message with elements in it: a link, a code sample, a bold word. The
 * message names each element as a placeholder,
 *
 *     "login_no_account": "No account yet? {register}"
 *
 * and `rich` puts the element where the translation puts the placeholder:
 *
 *     rich(m.login_no_account, { register: <Link to="/register">{m.nav_register()}</Link> })
 *
 * The element's own text is a message of its own, so word order stays the
 * translator's.
 */
export function rich<Name extends string>(
  message: (inputs: NoInfer<Record<Name, string>>) => string,
  parts: Record<Name, ReactNode>,
): ReactNode {
  const marks = Object.fromEntries(Object.keys(parts).map((name) => [name, `${MARK}${name}${MARK}`]));
  const pieces = message(marks as Record<Name, string>)
    .split(MARK)
    .map((piece, index) => (index % 2 === 0 ? piece : parts[piece as Name]));
  // Passed one by one rather than as an array, the pieces need no keys.
  return createElement(Fragment, null, ...pieces);
}
