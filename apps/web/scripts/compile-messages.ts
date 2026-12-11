import { compile } from '@inlang/paraglide-js';
import { paraglide } from '../paraglide.options.ts';

// The messages compile to typed functions in app/paraglide, which the app and
// its tests import. Vite does the same while building and serving.
await compile(paraglide);
