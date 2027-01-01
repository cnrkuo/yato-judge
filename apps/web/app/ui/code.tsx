import { CODE_MAX_LENGTH, LANGUAGE_FAMILIES, LANGUAGES, Language, languageName, VARIANT_NAME } from '@yato/contract';
import type { ChangeEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import { formatNumber } from '~/lib/time';
import { m } from '~/paraglide/messages';
import { code as css } from './classes';
import type { CodeEditor, EditorLanguage } from './code-editor.client';
import { createCopyButton } from './copy-button';
import * as form from './form.css';
import { srOnly } from './text.css';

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
 * Picks the language of a submission, then one of its variants, among
 * `languages` (by default every variant); `defaultValue` starts selected
 * when it is among them. The form submits one field, `language`, holding the
 * variant. The server renders that field alone, its variants grouped by
 * language; once mounted, a language menu appears before it. On the client it
 * restores the variant last chosen for a submission when the current problem
 * allows it.
 */
export function LanguageSelect({
  languages = LANGUAGES,
  defaultValue = Language.CPP,
}: {
  languages?: readonly Language[];
  defaultValue?: Language;
}) {
  const families = LANGUAGE_FAMILIES.map((family) => ({
    ...family,
    variants: family.variants.filter((variant) => languages.includes(variant)),
  })).filter((family) => family.variants.length > 0);
  const allowed = families.flatMap((family) => family.variants);
  const fallback = allowed.includes(defaultValue) ? defaultValue : (allowed[0] ?? Language.CPP);
  const [chosen, setVariant] = useState<Language>(fallback);
  // The chosen variant may stop being allowed when the problem changes without a remount.
  const variant = allowed.includes(chosen) ? chosen : fallback;
  // Switching menus only after mount keeps the first client render equal to the server's.
  const [mounted, setMounted] = useState(false);
  const select = useRef<HTMLSelectElement>(null);
  // The variant the page (the code editor) last heard of.
  const announced = useRef(variant);
  const key = allowed.join(',');

  useEffect(() => {
    setMounted(true);
    const remembered = rememberedLanguage();
    if (remembered && key.split(',').includes(remembered)) setVariant(remembered);
  }, [key]);

  useEffect(() => {
    if (announced.current === variant) return;
    announced.current = variant;
    // The code editor follows the select through this event.
    select.current?.dispatchEvent(new Event('change', { bubbles: true }));
  }, [variant]);

  const choose = (language: Language) => {
    setVariant(language);
    rememberLanguage(language);
  };
  const family = families.find((candidate) => candidate.variants.includes(variant));
  const choices = family?.variants ?? allowed;
  return (
    <>
      {mounted && (
        <select
          className={`${form.select} ${form.inputWidth.auto}`}
          value={family?.id}
          aria-label={m.ui_language()}
          onChange={(event) => {
            const next = families.find((candidate) => candidate.id === event.currentTarget.value);
            if (next?.variants[0]) choose(next.variants[0]);
          }}>
          {families.map((candidate) => (
            <option key={candidate.id} value={candidate.id}>
              {candidate.name}
            </option>
          ))}
        </select>
      )}
      <select
        ref={select}
        className={`${form.select} ${form.inputWidth.auto}`}
        name="language"
        value={variant}
        hidden={mounted && choices.length === 1}
        aria-label={mounted ? m.ui_variant() : m.ui_language()}
        onChange={(event) => {
          announced.current = event.currentTarget.value as Language;
          choose(announced.current);
        }}>
        {mounted
          ? choices.map((language) => (
              <option key={language} value={language}>
                {VARIANT_NAME[language]}
              </option>
            ))
          : families.map((candidate) => (
              <optgroup key={candidate.id} label={candidate.name}>
                {candidate.variants.map((language) => (
                  <option key={language} value={language}>
                    {VARIANT_NAME[language]}
                  </option>
                ))}
              </optgroup>
            ))}
      </select>
    </>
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
  java25: 'java',
};

/** Calls `start` once `element` is on the screen or half a screen from it. Returns the function that calls it off. */
function whenNear(element: Element, start: () => void): () => void {
  if (!('IntersectionObserver' in window)) {
    start();
    return () => {};
  }
  const observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      start();
    },
    { rootMargin: '50%' },
  );
  observer.observe(element);
  return () => observer.disconnect();
}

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
 * while the page loads. Monaco, a megabyte, takes its place in the same box
 * once the reader comes near: many open a problem only to read it. The hidden
 * textarea stays where it was and receives every change, so the form submits
 * it as before.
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

    // Taking the textarea away would lose the character an input method is composing in it.
    let composed = Promise.resolve();
    const compose = () => {
      composed = new Promise((done) => source.addEventListener('compositionend', () => done(), { once: true }));
    };
    source.addEventListener('compositionstart', compose);

    let cancelled = false;
    const load = () =>
      import('./code-editor.client')
        .then(({ mountCodeEditor }) =>
          cancelled ? null : mountCodeEditor(mount, source, language(), setAtLimit, () => composed),
        )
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
    const callOff = whenNear(source, load);
    return () => {
      callOff();
      cancelled = true;
      source.removeEventListener('compositionstart', compose);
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
          className={`${form.textarea} ${form.monoInput}`}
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
      <output className={atLimit ? form.hint : undefined}>
        {atLimit && maxLength !== undefined && m.ui_characters_kept({ count: formatNumber(maxLength) })}
      </output>
      {fromFile && (
        <label className={css.fileLink}>
          {m.ui_load_from_file()}
          <input type="file" className={srOnly} onChange={loadFile} />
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
      <input type="file" className={srOnly} onChange={load} />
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
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!copy || !frame.current || !source.current) return;
    const button = createCopyButton({
      className: css.copy,
      label: m.ui_copy_code(),
      source: () => source.current,
    });
    frame.current.append(button.button, button.status);
    return () => {
      button.dispose();
      button.button.remove();
      button.status.remove();
    };
  }, [copy]);
  const box = (
    <div
      ref={source}
      className={[css.code, lineNumbers && css.numbered, scroll && css.scroll].filter(Boolean).join(' ')}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
  if (!copy) return box;
  return (
    <div ref={frame} className={css.frame}>
      {box}
    </div>
  );
}
