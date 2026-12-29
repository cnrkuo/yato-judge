# Translating the interface

Every string that the web app shows is a message in this directory.

## The files

- `en.json` is the source. Keep its keys and English text, because the rest of the app calls each message by name.
- `zh-TW.json` holds the Traditional Chinese translation. If it lacks a message, the app shows the message in English. Thus an incomplete translation still works, and you can commit it at any time.
- Add a message to `en.json` only in code changes, not while you translate.

The keys are in snake_case and start with the page or area that they belong to. A sentence is one message, with placeholders where values go. Never assemble a sentence from pieces.

## The order

Translate the student pages first, by key prefix:

`nav_`, `ui_`, `verdict_`, `time_`, `problem_`, `problems_`, `submission_`, `contest_`, `board_`, `login_`, `register_`, `settings_`, `error_`, then `admin_`.

`pnpm i18n:todo` lists everything that has no translation yet.

## Placeholders

A placeholder such as `{limitMb}` must stay exactly as written, with its name and braces, because the code fills it in.

```json
"problem_attachment_limit": "Up to {limitMb} MB"
```

Do not translate the name inside the braces. Do not add, rename or drop placeholders. `pnpm i18n:check` compares them with English, and names any message that differs.

## Plural forms

A message that changes with a count is a list of variants. The list holds one object with `declarations`, `selectors` and a `match` map from form to text. Traditional Chinese usually needs only the `other` form. But every form that English has must be present, with the same placeholders.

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

- `pnpm i18n:todo` prints each message that is still in English, its English text, and the files that use it.
- `pnpm i18n:check` fails on a key that English does not have, or a message whose placeholders differ from English. It lists the messages that are still missing, and does not fail on them. Commit only when it passes.

## Checking a translation

1. Run the app (`pnpm dev:web`) and sign in.
2. Select 正體中文 under Settings → Preferences. The page reloads in that language.
3. Open the pages that `pnpm i18n:todo` listed for the keys that you translated.
4. Look for truncated layouts, untranslated fragments and wrong values in placeholders.
5. Change back to English, and check that the same pages are unchanged.

The site stores your choice on your account. A logout clears the cookie, so the next person on a shared computer follows their own browser.

## Drafting a first pass with an LLM

Copy the prompt below into a chat, with the batch that you want to translate. Review every line before you commit. A machine translation is a draft, not a finished translation.

```text
You are translating the user interface of YATO Judge, an online judge used in
Taiwanese school computer labs, from English into Traditional Chinese as used
in Taiwan, written in 正體中文. Use Traditional characters throughout and the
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
