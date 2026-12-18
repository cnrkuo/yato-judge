import { CODE_MAX_LENGTH, LANGUAGE_LABEL, LANGUAGES, Language, languageName } from '@yato/contract';
import type { ChangeEvent, RefObject } from 'react';
import { useEffect, useRef, useState } from 'react';
import { formatNumber } from '~/lib/time';
import { m } from '~/paraglide/messages';
import { code as css, css as kit } from './classes';
import { COPIED_MS, copyText } from './clipboard';
import type { CodeEditor, EditorLanguage } from './code-editor.client';

export { languageName };

export function parseLanguage(value: FormDataEntryValue | null): Language {
  return LANGUAGES.find((language) => language === value) ?? Language.CPP;
}

/** Where the browser remembers the language last chosen for a submission. */
const LANGUAGE_STORAGE_KEY = 'yato_submission_language';

function rememberedLanguage(): Language | null {
  try {
    const stored = localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return LANGUAGES.find((language) => language === stored) ?? null;
  } catch {
    return null;
  }
}

function rememberLanguage(language: Language) {
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
  } catch {
    // Storage denied: the select still works for this page.
  }
}

/**
 * Picks the language of a submission among `languages` (by default every
 * one); `defaultValue` starts selected when it is among them. On the
 * client it restores the language last chosen for a submission when the
 * current problem allows it.
 */
export function LanguageSelect({
  languages = LANGUAGES,
  defaultValue = Language.CPP,
}: {
  languages?: readonly Language[];
  defaultValue?: Language;
}) {
  const select = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    const field = select.current;
    const remembered = rememberedLanguage();
    if (!field || !remembered || !languages.includes(remembered) || field.value === remembered) return;
    field.value = remembered;
    // The code editor follows the select through this event.
    field.dispatchEvent(new Event('change', { bubbles: true }));
  }, [languages]);
  return (
    <select
      ref={select}
      className={`${kit.select} ${kit.inputWidth.auto}`}
      name="language"
      defaultValue={languages.includes(defaultValue) ? defaultValue : languages[0]}
      aria-label={m.ui_language()}
      onChange={(event) => rememberLanguage(event.currentTarget.value as Language)}>
      {languages.map((language) => (
        <option key={language} value={language}>
          {LANGUAGE_LABEL[language]}
        </option>
      ))}
    </select>
  );
}

/** The editors on the page, by the textarea each took over: a file's text goes in through them. */
const editors = new WeakMap<HTMLTextAreaElement, CodeEditor>();

/** Puts `text` in `field`, through its editor once that has taken over. */
function fill(field: HTMLTextAreaElement, text: string) {
  const editor = editors.get(field);
  if (editor) editor.replace(text);
  else field.value = text;
}

/** The text of the file just chosen in a picker, which is cleared so the same file can be chosen again. */
async function chosenText(picker: HTMLInputElement): Promise<string | null> {
  const file = picker.files?.[0];
  picker.value = '';
  return file ? file.text() : null;
}

export const EDITOR_LANGUAGE: Record<Language, EditorLanguage> = {
  c: 'c',
  cpp: 'cpp',
  cpp23: 'cpp',
  'clang-c': 'c',
  'clang-cpp17': 'cpp',
  'clang-cpp23': 'cpp',
  py3: 'python',
  pypy3: 'python',
  java: 'java',
};

interface EditorInputProps {
  name: string;
  /** The accessible name, read out for the editor. */
  label: string;
  rows: number;
  maxLength?: number;
  defaultValue?: string;
  placeholder?: string;
  required: boolean;
  /** The grammar; without one, the editor follows the form's `language` select. */
  language?: EditorLanguage;
  /** Offers to load the text from a local file. */
  fromFile: boolean;
}

/**
 * Text for a form, typed in Monaco (the editor of VS Code).
 *
 * The server renders a plain textarea, which works without JavaScript and
 * while the page loads. In the browser, Monaco then takes its place, in the
 * same box: the hidden textarea stays where it was and receives every
 * change, so the form submits it as before.
 *
 * Put it in a `<Fieldset>` rather than a `<Field>`: a `<label>` would hand
 * clicks in the editor to the hidden textarea.
 */
function EditorInput({
  name,
  label,
  rows,
  maxLength,
  defaultValue,
  placeholder,
  required,
  language: fixed,
  fromFile,
}: EditorInputProps) {
  const area = useRef<HTMLTextAreaElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<CodeEditor | null>(null);
  const [ready, setReady] = useState(false);
  // The editor cut what went past `maxLength`.
  const [atLimit, setAtLimit] = useState(false);

  useEffect(() => {
    const source = area.current;
    const mount = host.current;
    if (!source || !mount) return;
    const form = source.form;
    const found = fixed ? null : form?.elements.namedItem('language');
    const select = found instanceof HTMLSelectElement ? found : null;
    const language = () => fixed ?? EDITOR_LANGUAGE[parseLanguage(select?.value ?? null)];
    const follow = () => editor.current?.setLanguage(language());
    // A hidden textarea cannot say "fill out this field", so an empty
    // submission stops here, and the editor gets the focus instead.
    const refuseEmpty = (event: SubmitEvent) => {
      if (required && editor.current && source.value === '') {
        event.preventDefault();
        editor.current.focus();
      }
    };

    let cancelled = false;
    import('./code-editor.client')
      .then(({ mountCodeEditor }) => (cancelled ? null : mountCodeEditor(mount, source, language(), setAtLimit)))
      .then((created) => {
        if (!created) return;
        // Unmounted while the editor was loading.
        if (cancelled) {
          created.dispose();
          return;
        }
        editor.current = created;
        editors.set(source, created);
        select?.addEventListener('change', follow);
        form?.addEventListener('submit', refuseEmpty);
        setReady(true);
      })
      .catch(() => {
        // The textarea stays in charge.
      });
    return () => {
      cancelled = true;
      select?.removeEventListener('change', follow);
      form?.removeEventListener('submit', refuseEmpty);
      editors.delete(source);
      editor.current?.dispose();
      editor.current = null;
    };
  }, [fixed, required]);

  const loadFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const text = await chosenText(event.target);
    if (text !== null && area.current) fill(area.current, text);
  };

  const prose = fixed === 'markdown';
  return (
    <div>
      <div className={ready ? css.editorReady : css.editor}>
        <textarea
          ref={area}
          className={`${kit.textarea} ${kit.monoInput}`}
          name={name}
          rows={rows}
          maxLength={maxLength}
          defaultValue={defaultValue}
          // Code is not words; prose may be spell-checked until the editor loads.
          spellCheck={prose ? undefined : false}
          autoCapitalize={prose ? undefined : 'off'}
          autoCorrect={prose ? undefined : 'off'}
          aria-label={label}
          placeholder={placeholder}
          required={required && !ready}
          // Once the editor is there, it is the one to type in.
          aria-hidden={ready || undefined}
          tabIndex={ready ? -1 : undefined}
        />
        <div ref={host} className={css.editorHost} />
      </div>
      {/* Always there, so screen readers announce it when it fills. */}
      <output className={atLimit ? kit.fieldHint : undefined}>
        {atLimit && maxLength !== undefined && m.ui_characters_kept({ count: formatNumber(maxLength) })}
      </output>
      {fromFile && (
        <label className={css.fileLink}>
          {m.ui_load_from_file()}
          <input type="file" className={kit.srOnly} onChange={loadFile} />
        </label>
      )}
    </div>
  );
}

/**
 * Source code for a form, which can also be loaded from a local file. By
 * default the code of a submission: required, in the language the form's
 * `language` select names; give `language` for code in a fixed one (a
 * checker), and `required={false}` when it may stay empty. `fromFile={false}`
 * leaves the file to a `<LoadFromFile>` in the form's footer.
 */
export function CodeInput({
  name = 'code',
  label = m.ui_source_code(),
  maxLength = CODE_MAX_LENGTH,
  rows = 16,
  defaultValue,
  placeholder = m.ui_code_placeholder(),
  required = true,
  language,
  fromFile = true,
}: {
  name?: string;
  label?: string;
  maxLength?: number;
  rows?: number;
  defaultValue?: string;
  placeholder?: string;
  required?: boolean;
  language?: Exclude<EditorLanguage, 'markdown'>;
  fromFile?: boolean;
}) {
  return (
    <EditorInput
      name={name}
      label={label}
      rows={rows}
      maxLength={maxLength}
      defaultValue={defaultValue}
      placeholder={placeholder}
      required={required}
      language={language}
      fromFile={fromFile}
    />
  );
}

/**
 * "Load from file", a secondary button for a form's footer: loads the
 * chosen file into the form's `name` field, a `<CodeInput fromFile={false}>`.
 */
export function LoadFromFile({ name = 'code' }: { name?: string }) {
  const load = async (event: ChangeEvent<HTMLInputElement>) => {
    const field = event.target.form?.elements.namedItem(name);
    const text = await chosenText(event.target);
    if (text !== null && field instanceof HTMLTextAreaElement) fill(field, text);
  };
  return (
    <label className={css.fileButton}>
      {m.ui_load_file()}
      <input type="file" className={kit.srOnly} onChange={load} />
    </label>
  );
}

/** Markdown for a form (statements, descriptions), highlighted as it is typed; it may stay empty. */
export function MarkdownInput({
  name,
  label,
  rows = 8,
  maxLength,
  defaultValue,
  placeholder,
}: {
  name: string;
  label: string;
  rows?: number;
  maxLength?: number;
  defaultValue?: string;
  placeholder?: string;
}) {
  return (
    <EditorInput
      name={name}
      label={label}
      rows={rows}
      maxLength={maxLength}
      defaultValue={defaultValue}
      placeholder={placeholder}
      required={false}
      language="markdown"
      fromFile={false}
    />
  );
}

/**
 * Shows the server's `highlight()` output (lib/highlight.server).
 * The HTML comes from Shiki, never from the author directly.
 * With `copy`, it offers a Copy button for the code once hydrated.
 */
export function CodeView({
  html,
  lineNumbers = true,
  scroll = false,
  copy = false,
}: {
  html: string;
  lineNumbers?: boolean;
  /** Scroll long content inside a block of limited height. */
  scroll?: boolean;
  /** Offer a Copy button for the code. */
  copy?: boolean;
}) {
  const source = useRef<HTMLDivElement>(null);
  const box = (
    <div
      ref={source}
      className={[css.code, lineNumbers && css.numbered, scroll && css.scroll].filter(Boolean).join(' ')}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
  if (!copy) return box;
  return (
    <div className={css.frame}>
      {box}
      <CopyButton source={source} />
    </div>
  );
}

/** A Copy button for the text of `source`, shown once the page has hydrated. */
function CopyButton({ source }: { source: RefObject<HTMLElement | null> }) {
  const [copied, setCopied] = useState(false);
  const [ready, setReady] = useState(false);
  const reset = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    setReady(true);
    return () => clearTimeout(reset.current);
  }, []);
  if (!ready) return null;
  const copy = async () => {
    const target = source.current;
    if (!target || !(await copyText(target))) return;
    setCopied(true);
    clearTimeout(reset.current);
    reset.current = setTimeout(() => setCopied(false), COPIED_MS);
  };
  return (
    <>
      <button type="button" className={css.copy} aria-label={m.ui_copy_code()} onClick={() => void copy()}>
        {copied ? m.ui_copied() : m.ui_copy()}
      </button>
      <span className={kit.srOnly} role="status">
        {copied ? m.ui_copied() : ''}
      </span>
    </>
  );
}
