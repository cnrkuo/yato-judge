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
      const link = target instanceof Element ? target.closest('a') : null;
      if (link?.origin !== location.origin) return;
      for (const { route } of router.match(link.pathname) ?? []) {
        const files = framework.manifest.routes[route.id];
        if (!files || framework.routeModules[route.id]) continue;
        for (const file of [files.module, ...(files.imports ?? [])]) preloadModule(file);
      }
    };
    // A touch, too, begins with `pointerover`.
    document.addEventListener('pointerover', preload);
    document.addEventListener('focusin', preload);
    return () => {
      document.removeEventListener('pointerover', preload);
      document.removeEventListener('focusin', preload);
    };
  }, [router, framework]);
}
