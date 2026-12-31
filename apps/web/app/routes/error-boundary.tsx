import { ErrorPage } from '~/components/error-page';

/**
 * Around every page: an error on one shows in its place, so the header and
 * the footer, which belong to the root, stay where they are.
 */
export { Outlet as default } from 'react-router';
export { ErrorPage as ErrorBoundary };
