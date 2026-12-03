import { CODE_MAX_LENGTH, LANGUAGE_LABEL, LANGUAGES, Language, languageName } from '@yato/contract';
import type { ChangeEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import { code as css, css as kit } from './classes';
import type { CodeEditor, EditorLanguage } from './code-editor.client';

export { languageName };

export function parseLanguage(value: FormDataEntryValue | null): Language {
  return LANGUAGES.find((language) => language === value) ?? Language.CPP;
}

/**
 * Picks the language of a submission among `languages` (by default every
 * one); `defaultValue` starts selected when it is among them.
 */
export function LanguageSelect({
  languages = LANGUAGES,
  defaultValue = Language.CPP,
}: {
  languages?: readonly Language[];
  defaultValue?: Language;
}) {
  return (
    <select
      className={`${kit.select} ${kit.inputWidth.auto}`}
      name="language"
      defaultValue={languages.includes(defaultValue) ? defaultValue : languages[0]}
      aria-label="Language">
      {languages.map((language) => (
        <option key={language} value={language}>
          {LANGUAGE_LABEL[language]}
        </option>
      ))}
    </select>
  );
}

/** The editor's grammar for each judge language. */
export const EDITOR_LANGUAGE: Record<Language, EditorLanguage> = {
  c: 'c',
  cpp: 'cpp',
  cpp23: 'cpp',
  'clang-cpp17': 'cpp',
  'clang-cpp23': 'cpp',
  py3: 'python',
};

interface EditorInputProps {
  name: string;
  /** The accessible name, read out for the editor. */
  label: string;
  rows: number;
  maxLength?: number;
  defaultValue?: string;
  placeholder?: string;
  /** Refuses to submit the form while empty. */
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
 * same box: the textarea stays where it was, hidden, and receives every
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
      editor.current?.dispose();
      editor.current = null;
    };
  }, [fixed, required]);

  const loadFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const text = await file.text();
    if (editor.current) editor.current.replace(text);
    else if (area.current) area.current.value = text;
  };

  const prose = fixed === 'markdown';
  return (
    <div>
      <div className={ready ? css.editorReady : css.editor}>
        <textarea
          ref={area}
          className={`${kit.input} ${kit.monoInput}`}
          name={name}
          rows={rows}
          maxLength={maxLength}
          defaultValue={defaultValue}
          // Code is not words; prose typed before the editor loads may be checked.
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
      <output className={atLimit ? `d-block ${kit.fieldHint}` : undefined}>
        {atLimit &&
          maxLength !== undefined &&
          `Up to ${maxLength.toLocaleString('en-US')} characters: the rest was left out.`}
      </output>
      {fromFile && (
        <label className={css.fileLink}>
          or load it from a file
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
 * checker), and `required={false}` when it may stay empty.
 */
export function CodeInput({
  name = 'code',
  label = 'Source code',
  maxLength = CODE_MAX_LENGTH,
  rows = 16,
  defaultValue,
  placeholder = 'Paste your source code here',
  required = true,
  language,
}: {
  name?: string;
  label?: string;
  maxLength?: number;
  rows?: number;
  defaultValue?: string;
  placeholder?: string;
  required?: boolean;
  language?: Exclude<EditorLanguage, 'markdown'>;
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
      fromFile
    />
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
 * Shows code highlighted on the server by `highlight()` (lib/highlight.server).
 * The HTML comes from Shiki, never from the author directly.
 */
export function CodeView({
  html,
  lineNumbers = true,
  scroll = false,
}: {
  html: string;
  lineNumbers?: boolean;
  /** Scroll long content inside a block of limited height. */
  scroll?: boolean;
}) {
  return (
    <div
      className={[css.code, lineNumbers && css.numbered, scroll && css.scroll].filter(Boolean).join(' ')}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
