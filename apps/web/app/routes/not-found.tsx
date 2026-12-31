import { data } from 'react-router';

/**
 * Every address that no other route has. Without this route such an address
 * would fail before the root's loader runs, and its error page would have no
 * header, footer or theme.
 */
export function loader(): never {
  throw data(null, { status: 404 });
}

export const action = loader;

/** Never rendered. Without a component, React Router would answer with bare data instead of the error page. */
export default function NotFound() {
  return null;
}
