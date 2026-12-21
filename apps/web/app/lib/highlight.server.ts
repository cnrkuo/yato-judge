import type { Language } from '@yato/contract';
import type { Root } from 'hast';
import { createHighlighterCore, type HighlighterCore } from 'shiki/core';
import { createOnigurumaEngine } from 'shiki/engine/oniguruma';
import { highlightTheme } from './highlight-theme';

/**
 * Syntax highlighting with Shiki, on the server. Loaders call `highlight()`
 * and send finished HTML, so pages that only show code download no
 * highlighter. (The code editor runs the same grammars and theme in the
 * browser: see ui/code-editor.client.)
 *
 * The theme (lib/highlight-theme) does not contain colours. It emits CSS
 * variables (`--shiki-token-keyword`, …) which `styles/app.css` defines.
 */

let highlighter: Promise<HighlighterCore> | undefined;
function getHighlighter(): Promise<HighlighterCore> {
  highlighter ??= createHighlighterCore({
    themes: [highlightTheme],
    langs: [
      import('shiki/langs/c.mjs'),
      import('shiki/langs/cpp.mjs'),
      import('shiki/langs/python.mjs'),
      import('shiki/langs/java.mjs'),
      import('shiki/langs/javascript.mjs'),
      import('shiki/langs/typescript.mjs'),
      import('shiki/langs/rust.mjs'),
      import('shiki/langs/go.mjs'),
      import('shiki/langs/json.mjs'),
      import('shiki/langs/shellscript.mjs'),
    ],
    // The Oniguruma engine (WebAssembly) is the one TextMate grammars are
    // written for. Shiki's pure-JavaScript engine cannot run every pattern
    // of the C++ grammar and leaves function bodies uncoloured.
    engine: createOnigurumaEngine(import('shiki/wasm')),
  });
  return highlighter;
}

/** The grammar for each of the judge's language ids; a new language fails to compile until it has one. */
const JUDGE_LANGUAGES: Record<Language, string> = {
  c: 'c',
  cpp: 'cpp',
  cpp23: 'cpp',
  'clang-c': 'c',
  'clang-cpp17': 'cpp',
  'clang-cpp23': 'cpp',
  py3: 'python',
  pypy3: 'python',
  java: 'java',
  java25: 'java',
};

/** Names authors write after ``` in Markdown, and the judge's language ids. */
const ALIASES: Record<string, string> = {
  ...JUDGE_LANGUAGES,
  'c++': 'cpp',
  cc: 'cpp',
  py: 'python',
  python: 'python',
  python3: 'python',
  js: 'javascript',
  javascript: 'javascript',
  ts: 'typescript',
  typescript: 'typescript',
  rust: 'rust',
  rs: 'rust',
  go: 'go',
  json: 'json',
  sh: 'shellscript',
  bash: 'shellscript',
  shell: 'shellscript',
};

const resolve = (language: string | undefined) => (language && ALIASES[language.toLowerCase()]) || 'text';

/** Highlights source code to HTML (`<pre class="shiki"><code>…`). */
export async function highlight(code: string, language: Language | string | undefined): Promise<string> {
  const shiki = await getHighlighter();
  return shiki.codeToHtml(code.replace(/\n$/, ''), { lang: resolve(language), theme: highlightTheme.name ?? '' });
}

/** Same, as a syntax tree — used when splicing code blocks into Markdown. */
export async function highlightToHast(code: string, language: string | undefined): Promise<Root> {
  const shiki = await getHighlighter();
  return shiki.codeToHast(code.replace(/\n$/, ''), {
    lang: resolve(language),
    theme: highlightTheme.name ?? '',
  }) as Root;
}
