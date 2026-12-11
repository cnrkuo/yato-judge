/**
 * The messages (messages/<locale>.json) and how a request chooses one.
 *
 * `custom-page` is defined in the browser only (lib/locale.ts): it keeps the
 * language the server rendered into `<html lang>`, so hydration matches.
 * On the server `custom-browser` reads the request's `Accept-Language`.
 */
import type { CompilerOptions } from '@inlang/paraglide-js';

export const paraglide: Pick<CompilerOptions, 'project' | 'outdir' | 'strategy' | 'cookieName' | 'emitTsDeclarations'> =
  {
    project: './project.inlang',
    outdir: './app/paraglide',
    strategy: ['custom-page', 'cookie', 'custom-browser', 'baseLocale'],
    cookieName: 'yato_locale',
    // Typed message functions and runtime, for typecheck and the editors.
    emitTsDeclarations: true,
  };
