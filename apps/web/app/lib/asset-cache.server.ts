import type { MiddlewareHandler } from 'hono';

/**
 * For the files Vite names after their content: a name never comes to mean
 * something else, so a browser that has the file need not ask for it again,
 * not even when the page is reloaded.
 */
export function keepForever(): MiddlewareHandler {
  return async (c, next) => {
    await next();
    if (c.res.ok) c.header('Cache-Control', 'public, max-age=31536000, immutable');
  };
}
