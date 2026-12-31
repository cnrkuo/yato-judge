import { use, useEffect } from 'react';
import { preloadModule } from 'react-dom';
import {
  UNSAFE_DataRouterContext as DataRouterContext,
  UNSAFE_FrameworkContext as FrameworkContext,
} from 'react-router';

/**
 * Fetches the scripts of a page when the reader points at a link to it,
 * touches it or moves the focus there, so they are on their way before the
 * click.
 *
 * React Router alone starts at the click, and finds them one step after the
 * other: the page's script, what that imports, what those import. Three round
 * trips, where the page's data takes one. Its `prefetch="intent"` knows the
 * whole list too, but also runs the loaders of every page the pointer passes,
 * for answers that no browser may keep.
 */
export function usePagePreload(): void {
  const router = use(DataRouterContext)?.router;
  const framework = use(FrameworkContext);
  useEffect(() => {
    if (!router || !framework) return;
    const preload = ({ target }: Event) => {
      const link = (target as Element).closest('a');
      if (link?.origin !== location.origin) return;
      for (const { route } of router.match(link.pathname) ?? []) {
        const files = framework.manifest.routes[route.id];
        if (!files || framework.routeModules[route.id]) continue;
        for (const file of [files.module, ...(files.imports ?? [])]) preloadModule(file);
      }
    };
    // Safari remembers a script that it could not fetch ahead, for one of these links or one of Vite's: a page that
    // needs it opens without any script running, even after a reload. Asking for it in another way makes it forget.
    const forget = ({ target }: Event) => {
      if (target instanceof HTMLLinkElement && target.rel === 'modulepreload') fetch(target.href).catch(() => {});
    };
    // A touch, too, begins with `pointerover`.
    document.addEventListener('pointerover', preload);
    document.addEventListener('focusin', preload);
    // `error` does not bubble, but it can be caught on its way down.
    document.addEventListener('error', forget, true);
    return () => {
      document.removeEventListener('pointerover', preload);
      document.removeEventListener('focusin', preload);
      document.removeEventListener('error', forget, true);
    };
  }, [router, framework]);
}
