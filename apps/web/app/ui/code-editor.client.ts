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
import 'monaco-editor/languages/definitions/markdown/register';
import 'monaco-editor/languages/definitions/python/register';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import { createHighlighterCore } from 'shiki/core';
import { createOnigurumaEngine } from 'shiki/engine/oniguruma';
import { highlightTheme, resolveTheme } from '~/lib/highlight-theme';
import { code as codeCss } from './classes';
import { type ContentChange, overflow } from './max-length';

// Diffing, links and word suggestions run in a worker, bundled and served
// from this site like everything else.
self.MonacoEnvironment = { getWorker: () => new EditorWorker() };

const THEME = highlightTheme.name ?? 'yato';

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
 * `.oj-code`, framed like the textarea the editor replaces.
 */
function editorTheme(frame: HTMLElement) {
  const probe = document.createElement('div');
  probe.className = codeCss.code;
  probe.hidden = true;
  document.body.append(probe);
  const style = getComputedStyle(frame);
  const background = paint(style.backgroundColor) ?? '#000000';
  const variables = getComputedStyle(probe);
  const theme = resolveTheme(highlightTheme, (name) => paint(variables.getPropertyValue(name), background));
  probe.remove();

  const page = getComputedStyle(document.documentElement);
  const colour = (name: string) => paint(page.getPropertyValue(name), background);
  const frameColours: Record<string, string | undefined> = {
    'editor.background': background,
    'editor.foreground': paint(style.color, background),
    // As line numbers look next to highlighted code elsewhere (.oj-code-numbered).
    'editorLineNumber.foreground': colour('--bs-secondary-color'),
    'editorGutter.background': background,
    'editorWidget.background': colour('--bs-tertiary-bg'),
    'editorWidget.border': colour('--bs-border-color'),
  };
  return {
    ...theme,
    colors: {
      ...theme.colors,
      ...Object.fromEntries(Object.entries(frameColours).filter((entry): entry is [string, string] => !!entry[1])),
    },
  };
}

let highlighting: Promise<void> | undefined;
/**
 * Loads Shiki's grammars for the judge's languages and Markdown, and hands
 * Monaco their tokens (code blocks in Markdown are coloured too, in those
 * languages). Done once, before the first editor exists: a language then never
 * reaches Monaco's own tokenizer.
 */
function setUpHighlighting(frame: HTMLElement): Promise<void> {
  highlighting ??= (async () => {
    const theme = editorTheme(frame);
    const highlighter = await createHighlighterCore({
      themes: [theme],
      langs: [
        import('shiki/langs/c.mjs'),
        import('shiki/langs/cpp.mjs'),
        import('shiki/langs/python.mjs'),
        import('shiki/langs/markdown.mjs'),
      ],
      // The Oniguruma engine, as on the server: Shiki's JavaScript engine
      // cannot run every pattern of the C++ grammar.
      engine: createOnigurumaEngine(import('shiki/wasm')),
    });
    shikiToMonaco(highlighter, monaco);
    // The same token colours, over Monaco's dark theme for everything else
    // (selection, cursor, indent guides), as before. (@shikijs/monaco types
    // against monaco-editor-core, which this app does not install.)
    const tokens = textmateThemeToMonacoTheme(highlighter.getTheme(THEME)) as monaco.editor.IStandaloneThemeData;
    monaco.editor.defineTheme(THEME, { ...tokens, inherit: true });
  })();
  return highlighting;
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
 * Monaco's language (Shiki's names too): `c`, `cpp` or `python` for a judge
 * language, `markdown` for statements and other Markdown text.
 */
export type EditorLanguage = 'c' | 'cpp' | 'python' | 'markdown';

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
 */
export async function mountCodeEditor(
  host: HTMLElement,
  source: HTMLTextAreaElement,
  language: EditorLanguage,
  onLimit: (reached: boolean) => void = () => {},
): Promise<CodeEditor> {
  await setUpHighlighting(source);
  const style = getComputedStyle(source);
  const lineHeight = Number.parseFloat(style.lineHeight);
  const editor = monaco.editor.create(host, {
    value: source.value,
    language,
    theme: THEME,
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
      editor.dispose();
    },
  };
}
