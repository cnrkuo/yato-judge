# Translating the interface

Every string the web app shows is a message in this directory.

## The files

- `en.json` is the source. Keep its keys and English text; the rest of the app calls each message by name.
- `zh-TW.json` holds the Traditional Chinese translation. It starts empty, and a message it lacks is shown in English, so a half-finished translation still works and can be committed at any time.
- Add a message to `en.json` only in code changes, not while translating.

The keys are snake_case and start with the page or area they belong to. A sentence is one message, with placeholders where values go, never assembled from pieces.

## The order

Translate the student pages first, by key prefix:

`nav_`, `ui_`, `verdict_`, `time_`, `problem_`, `problems_`, `submission_`, `contest_`, `board_`, `login_`, `register_`, `settings_`, `error_`, then `admin_`.

Anything not yet translated is listed by `pnpm i18n:todo`.

## Placeholders

A placeholder such as `{limitMb}` must stay exactly as written, including its name and braces: the code fills it in.

```json
"problem_attachment_limit": "Up to {limitMb} MB"
```

Do not translate the name inside the braces, and do not add, rename or drop placeholders. `pnpm i18n:check` compares them with English and names any message that differs.

## Plural forms

A message that changes with a count is a list of variants: one object with `declarations`, `selectors` and a `match` map from form to text. Traditional Chinese usually needs only the `other` form, but every form English has must be present, with the same placeholders.

```json
"contest_rejected_attempts": [
  {
    "declarations": ["input count", "local countPlural = count: plural"],
    "selectors": ["countPlural"],
    "match": {
      "countPlural=one": "{count} rejected attempt",
      "countPlural=other": "{count} rejected attempts"
    }
  }
]
```

## Commands

- `pnpm i18n:todo` prints each message still in English, its English text, and the files that use it.
- `pnpm i18n:check` fails on a key English does not have, or a message whose placeholders differ from English. It lists the ones still missing without failing. Commit only when it passes.

## Checking a translation

1. Run the app (`pnpm dev:web`) and sign in.
2. Choose 繁體中文 under Settings → Preferences; the page reloads in the chosen language.
3. Visit the pages that `pnpm i18n:todo` listed for the keys you translated, and look for truncated layouts, untranslated fragments and wrong values in placeholders.
4. Switch back to English and check the same pages are unchanged.

Your choice is stored on your account. Logging out clears the cookie, so the next person on a shared computer follows their own browser.

## Drafting a first pass with an LLM

Copy the prompt below into a chat, with the batch you want translated. Review every line before committing; a machine translation is a draft, not a finished translation.

```text
You are translating the user interface of YATO Judge, an online judge used in
Taiwanese school computer labs, from English into Traditional Chinese as used
in Taiwan, written in 繁體中文. Use Traditional characters throughout and the
vocabulary of Taiwanese students and teachers; avoid Mainland terms.

Input: a JSON object mapping message keys to English strings, or to the
message-format plural variants (a list of objects with declarations, selectors
and match). Output: a JSON object with exactly the same keys and the same
structure, with only the text inside match values translated.

Rules:
- Keep every key unchanged.
- Keep every placeholder exactly as written, including its name inside braces
  ({limitMb}, {count}, ...); never translate, rename, add or remove one.
- Keep every plural form that English has, even where Chinese would use only
  one form; repeat the same text if needed.
- Do not translate product and language names (Accepted, Wrong Answer, C++17,
  Python 3, YATO Judge) unless told otherwise. Keep them as in the input.
- Do not translate code, command lines or file names.
- Do not add HTML or Markdown that the English text does not have.
- Translate one batch at a time, grouped by key prefix (settings_, problem_,
  ...), and return only the JSON object, with no explanation and no code fence.

Batch: <paste the English entries for one prefix here>
```
