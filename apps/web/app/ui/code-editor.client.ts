/**
 * Monaco, the editor of VS Code, for `<CodeInput>` and `<MarkdownInput>`.
 * Browser only (React Router never loads `.client` modules on the server),
 * and loaded on demand: pages without such an input never download it.
 *
 * The code is coloured by Shiki, with the grammars and the theme the server
 * highlights submissions with (lib/highlight.server), so code looks the same
 * in the editor as everywhere else on the site. Monaco's own language
 * definitions are kept for what they do besides colours: comments,
 * brackets, indentation. No TypeScript/CSS/HTML/JSON language services and
 * no LSP client are bundled.
 */
import { shikiToMonaco, textmateThemeToMonacoTheme } from '@shikijs/monaco';
import * as monaco from 'monaco-editor/editor';
import 'monaco-editor/features/register.all';
import 'monaco-editor/languages/definitions/cpp/register';
import 'monaco-editor/languages/definitions/java/register';
import 'monaco-editor/languages/definitions/markdown/register';
import 'monaco-editor/languages/definitions/python/register';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import { createHighlighterCore, type HighlighterCore } from 'shiki/core';
import { createOnigurumaEngine } from 'shiki/engine/oniguruma';
import { highlightTheme, resolveTheme } from '~/lib/highlight-theme';
import { currentPalette, type Palette, watchPalette } from '~/lib/theme';
import { code as codeCss } from './classes';
import { type ContentChange, overflow } from './max-length';

// Diffing, links and word suggestions run in a worker, which this site
// bundles and serves like any other script.
self.MonacoEnvironment = { getWorker: () => new EditorWorker() };

const THEME = highlightTheme.name ?? 'yato';

let highlighter: HighlighterCore | undefined;
/** One name per palette, so neither Shiki nor Monaco reuses colours cached under it. */
const themeName = (palette: Palette) => `${THEME}-${palette}`;
/** The palettes whose theme has been defined, or is being defined. */
const themes = new Map<string, Promise<void>>();

let canvas: HTMLCanvasElement | undefined;
/**
 * Any CSS colour (`rgb(…)`, `#fff`, a keyword, with or without alpha) as
 * Monaco wants it, `#rrggbb`: painted on a one-pixel canvas over `under`.
 */
function paint(color: string, under = '#000'): string | undefined {
  const value = color.trim();
  if (!value || !CSS.supports('color', value)) return undefined;
  canvas ??= document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return undefined;
  context.clearRect(0, 0, 1, 1);
  context.fillStyle = under;
  context.fillRect(0, 0, 1, 1);
  context.fillStyle = value;
  context.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0] = context.getImageData(0, 0, 1, 1).data;
  return `#${[r, g, b].map((part) => part.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * The site's syntax theme with the colours the stylesheet gives it on
 * `.oj-code`, framed like the textarea the editor replaces. Colours not set
 * here (menus, the command palette, the cursor) are Monaco's own defaults,
 * light or dark by the theme's `type`.
 */
function editorTheme(frame: HTMLElement, palette: Palette) {
  const probe = document.createElement('div');
  probe.className = codeCss.code;
  probe.hidden = true;
  document.body.append(probe);
  const style = getComputedStyle(frame);
  // The code background the syntax colours are checked against (contrast.test.ts), not the frame's own.
  const background = paint(getComputedStyle(document.documentElement).getPropertyValue('--oj-code-bg')) ?? '#000000';
  const variables = getComputedStyle(probe);
  const theme = resolveTheme(highlightTheme, (variable) => paint(variables.getPropertyValue(variable), background));
  probe.remove();

  const page = getComputedStyle(document.documentElement);
  const colour = (variable: string) => paint(page.getPropertyValue(variable), background);
  const frameColours: Record<string, string | undefined> = {
    'editor.background': background,
    'editor.foreground': paint(style.color, background),
    // As line numbers look next to highlighted code elsewhere (.oj-code-numbered).
    'editorLineNumber.foreground': colour('--oj-faint'),
    'editorGutter.background': background,
    'editorWidget.background': colour('--oj-raised'),
    'editorWidget.border': colour('--oj-line'),
  };
  return {
    ...theme,
    name: themeName(palette),
    type: palette,
    colors: {
      ...theme.colors,
      ...Object.fromEntries(Object.entries(frameColours).filter((entry): entry is [string, string] => !!entry[1])),
    },
  };
}

/**
 * Builds the palette's theme the first time that palette is active, reading
 * the stylesheet's computed colours, and defines it in both Shiki and
 * Monaco. Idempotent, and one build per palette even if two changes race.
 */
function ensureTheme(palette: Palette, frame: HTMLElement): Promise<void> {
  const name = themeName(palette);
  const existing = themes.get(name);
  if (existing) return existing;
  const pending = (async () => {
    if (!highlighter) throw new Error('The highlighter is not set up yet');
    await highlighter.loadTheme(editorTheme(frame, palette));
    const tokens = textmateThemeToMonacoTheme(highlighter.getTheme(name)) as monaco.editor.IStandaloneThemeData;
    monaco.editor.defineTheme(name, { ...tokens, inherit: true });
  })();
  themes.set(name, pending);
  pending.catch(() => themes.delete(name));
  return pending;
}

let highlighting: Promise<HighlighterCore> | undefined;
/**
 * Loads Shiki's grammars for the judge's languages and Markdown, and hands
 * Monaco their tokens (code blocks in Markdown are coloured too, in those
 * languages). Done once, before the first editor exists: a language then never
 * reaches Monaco's own tokenizer. The first palette's theme is built here,
 * from the colours active now.
 */
function setUpHighlighting(frame: HTMLElement, palette: Palette): Promise<HighlighterCore> {
  highlighting ??= (async () => {
    const name = themeName(palette);
    const created = await createHighlighterCore({
      themes: [editorTheme(frame, palette)],
      langs: [
        import('shiki/langs/c.mjs'),
        import('shiki/langs/cpp.mjs'),
        import('shiki/langs/python.mjs'),
        import('shiki/langs/java.mjs'),
        import('shiki/langs/markdown.mjs'),
      ],
      // The Oniguruma engine, as on the server: Shiki's JavaScript engine
      // cannot run every pattern of the C++ grammar.
      engine: createOnigurumaEngine(import('shiki/wasm')),
    });
    shikiToMonaco(created, monaco);
    highlighter = created;
    themes.set(name, Promise.resolve());
    return created;
  })();
  return highlighting;
}

/**
 * Editors currently mounted, so one `watchPalette` subscription re-colours
 * them all. The first editor to arrive starts it; the last to leave stops it.
 */
const frames = new Set<HTMLElement>();
let stopWatching: (() => void) | undefined;

function followPalette(frame: HTMLElement) {
  frames.add(frame);
  stopWatching ??= watchPalette((palette) => {
    // A live editor's frame reads the new palette's computed colours.
    const live = frames.values().next().value;
    if (!live) return;
    void ensureTheme(palette, live).then(() => monaco.editor.setTheme(themeName(palette)));
  });
}

function unfollowPalette(frame: HTMLElement) {
  frames.delete(frame);
  if (frames.size > 0) return;
  stopWatching?.();
  stopWatching = undefined;
}

/**
 * Highlighted code elsewhere does not colour brackets by depth. The text
 * model reads this from Monaco's configuration, where only the dotted key
 * exists: the `bracketPairColorization` editor option never reaches it.
 */
const plainBrackets = {
  'bracketPairColorization.enabled': false,
} as monaco.editor.IStandaloneEditorConstructionOptions;

/**
 * Monaco's language (Shiki's names too): `c`, `cpp`, `python` or `java` for a
 * judge language, `markdown` for statements and other Markdown text.
 */
export type EditorLanguage = 'c' | 'cpp' | 'python' | 'java' | 'markdown';

/**
 * Prose is not code: long lines wrap, words typed are not offered back as
 * suggestions, and characters that only look like ASCII (common in Chinese
 * text, such as full-width punctuation) are not boxed.
 */
const PROSE: monaco.editor.IStandaloneEditorConstructionOptions = {
  wordWrap: 'on',
  quickSuggestions: false,
  wordBasedSuggestions: 'off',
  unicodeHighlight: { ambiguousCharacters: false },
};

export interface CodeEditor {
  /** Replaces the content as one edit, which Undo takes back. */
  replace(text: string): void;
  setLanguage(language: EditorLanguage): void;
  focus(): void;
  dispose(): void;
}

/**
 * Opens an editor in `host`, starting from what `source` holds (typed before
 * the editor loaded, or restored by the browser). `source` keeps receiving
 * every change, so the surrounding form submits it as before, and its
 * `maxLength` holds in the editor too: what goes past it is cut from the end
 * of what was just typed, pasted or loaded. `onLimit` hears when that
 * happens (true) and when the text is shorter than the limit again (false).
 *
 * Someone may be typing in `source` by now: `settled` resolves when it may be
 * taken away, and the cursor moves to the same place in the editor.
 */
export async function mountCodeEditor(
  host: HTMLElement,
  source: HTMLTextAreaElement,
  language: EditorLanguage,
  onLimit: (reached: boolean) => void = () => {},
  settled: () => Promise<void> = () => Promise.resolve(),
): Promise<CodeEditor> {
  const palette = currentPalette();
  await setUpHighlighting(source, palette);
  await ensureTheme(palette, source);
  await settled();
  // Nothing below waits, so nothing can be typed into `source` between reading it and moving the cursor.
  followPalette(source);
  // With `fixedOverflowWidgets`, the right-click menu opens here in `host`,
  // beside the editor. Monaco gives its colours only to its own classes.
  host.classList.add('monaco-component');
  const style = getComputedStyle(source);
  const lineHeight = Number.parseFloat(style.lineHeight);
  const editor = monaco.editor.create(host, {
    value: source.value,
    language,
    theme: themeName(palette),
    ariaLabel: source.getAttribute('aria-label') ?? 'Source code',
    placeholder: source.placeholder,
    fontFamily: style.fontFamily,
    fontSize: Number.parseFloat(style.fontSize),
    ...(Number.isFinite(lineHeight) ? { lineHeight } : {}),
    automaticLayout: true,
    minimap: { enabled: false },
    scrollBeyondLastLine: false,
    // Let the page scroll on once the editor has reached its top or bottom.
    scrollbar: { alwaysConsumeMouseWheel: false },
    // Suggestions and hovers may reach beyond the editor's box.
    fixedOverflowWidgets: true,
    tabSize: 4,
    ...plainBrackets,
    ...(language === 'markdown' ? PROSE : {}),
  });
  const model = editor.getModel();
  // Line breaks count once, as the textarea and the API count them.
  model?.setEOL(monaco.editor.EndOfLineSequence.LF);
  if (model && document.activeElement === source) {
    const [start, end] = [source.selectionStart, source.selectionEnd].map((offset) => model.getPositionAt(offset));
    if (start && end) {
      editor.setSelection(monaco.Range.fromPositions(start, end));
      editor.revealPositionInCenterIfOutsideViewport(end);
    }
    editor.focus();
  }
  // `maxLength` is -1 when the textarea has none.
  const limit = source.maxLength >= 0 ? source.maxLength : Number.POSITIVE_INFINITY;
  // Monaco applies a whole edit before it reports it, one event per typed
  // character, so the overflow is cut once the edit's events are all in.
  let edits: (readonly ContentChange[])[] = [];
  let cutting = false;
  let reached = false;
  const cutOverflow = () => {
    const batch = edits;
    edits = [];
    // The editor may have gone in the meantime.
    if (!model || model.isDisposed()) return;
    const excess = model.getValueLength() - limit;
    if (excess <= 0) return;
    cutting = true;
    editor.executeEdits(
      'max-length',
      overflow(batch, excess).map(({ offset, length }) => ({
        range: monaco.Range.fromPositions(model.getPositionAt(offset), model.getPositionAt(offset + length)),
        text: '',
      })),
    );
    cutting = false;
    // Where the text now ends.
    const position = editor.getPosition();
    if (position) editor.revealPositionInCenterIfOutsideViewport(position);
    reached = true;
    onLimit(true);
  };
  const changes = editor.onDidChangeModelContent((event) => {
    source.value = editor.getValue();
    if (cutting || limit === Number.POSITIVE_INFINITY) return;
    if (reached && model && model.getValueLength() < limit) {
      reached = false;
      onLimit(false);
    }
    if (edits.length === 0) queueMicrotask(cutOverflow);
    edits.push(event.changes);
  });
  // The editor measures characters; web fonts arrive later than it starts.
  void document.fonts?.ready.then(() => monaco.editor.remeasureFonts());

  return {
    replace(text) {
      const model = editor.getModel();
      if (!model) return;
      editor.pushUndoStop();
      editor.executeEdits('load-file', [{ range: model.getFullModelRange(), text }]);
      editor.pushUndoStop();
      editor.setPosition({ lineNumber: 1, column: 1 });
      editor.revealLine(1);
    },
    setLanguage(next) {
      const model = editor.getModel();
      if (model) monaco.editor.setModelLanguage(model, next);
    },
    focus() {
      editor.focus();
    },
    dispose() {
      changes.dispose();
      unfollowPalette(source);
      editor.dispose();
    },
  };
}
