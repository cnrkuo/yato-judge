# Design: translations

Approved in conversation on 2026-12-10. Plan 8 (`plans/8-translations.md`) will be written from this file.

## Intent

Students should be able to use YATO in Traditional Chinese (`zh-TW`). Each user picks their language on the Settings page. The owner translates; the implementer builds the mechanism and writes no Chinese at all.

## Goals

- **Every user-visible string of the web app is moved into `apps/web/messages/en.json`,** student and admin pages alike. That covers the UI kit, the components, the routes, the verdict names as shown, and the time and duration texts in `app/lib/time.ts`. Keys are grouped by page through their prefix (`problem_…`, `submission_…`, `settings_…`, `admin_…`).
- **`apps/web/messages/zh-TW.json` exists with no entries.** A missing translation falls back to English, so a half-translated site works.
- **The language is a per-user setting:** a "Language" field on `/settings`, with Automatic (the default), English and 繁體中文. The native name is the one exception to "no Chinese": it's the language's own name, as every language menu shows it.
  - **Automatic, or a visitor who isn't signed in:** the browser's `Accept-Language` decides. Any `zh` variant picks `zh-TW` until another Chinese translation exists; anything unmatched picks English.
- **The server's errors are translatable.**
  - A domain error can carry a key and parameters, for example `attachment_too_large { limitMb: 32 }`. The keys and their parameter shapes are declared in `@yato/contract`, and the oRPC error's `data` carries them.
  - The web shows the translated message when it knows the key. Otherwise it shows the English message the API still sends, which also keeps other clients (the CLI from plan 6) working.
  - The messages students meet are converted first: login, registration, submitting, contests and rate limits. Others may keep plain messages, which stay English.
- **Dates and numbers** are formatted with the user's language (`Intl`). Times stay in the site's time zone.
- **`<html lang>` follows the language,** and the font stack falls back to the system's CJK fonts.
- **Checks:** `pnpm i18n:check` compares every locale with `en.json`.
  - It **fails** on keys that aren't in English, and on a translation whose placeholders (`{limitMb}`) differ from the English ones.
  - It **lists** missing translations without failing.
  - CI runs it.
  - `pnpm i18n:todo` prints each untranslated key with its English text and the source files that use it, so the translator sees where it appears.
- **A guide for the translator,** `apps/web/messages/README.md`, covers:
  - the files;
  - the order (student pages first, by prefix);
  - placeholders and plural variants;
  - checking a translation by switching the language in Settings;
  - a ready-to-paste LLM prompt for drafting a first pass to review.

## Non-goals

- Any `zh-TW` text written by the implementer.
- Translating problem statements, board posts or other content people write.
- Translating `docs/`, the CLI, or CSV exports. Exports stay English, so their columns are stable for spreadsheets.
- Locale prefixes in URLs (`/zh-TW/...`). Everyone shares the same URLs.
- The Monaco editor's own menus and command palette, which have their own localization system.
- ArkType's own validation summaries. Forms stop most bad input before the API, and what gets through stays English.

## Anti-goals

- A page that renders in English and then switches after hydration. The server renders in the user's language, and the browser hydrates with the same one.
- Strings assembled from fragments ("Time" + " limit"). Each sentence is one message, with placeholders.

## Approaches considered

- **Paraglide JS (chosen).**
  - Messages compile to typed functions, so a wrong or deleted key fails typecheck, and only used messages are bundled.
  - The files are plain JSON.
  - An earlier, unmerged attempt in this session confirmed it fits React Router and per-request server rendering.
- **i18next:** untyped keys, and the whole language file ships to the browser.
- **Lingui:** `.po` files suit translation platforms, but are heavier for one person editing by hand.

## Decisions on the how

- **Version:** `@inlang/paraglide-js` 3.5.1, with the inlang project in `apps/web/project.inlang` and the compiled output git-ignored (as the leftover `apps/web/app/paraglide/` already is).
- **Locale resolution, per request:**
  - the signed-in user's stored choice;
  - else `Accept-Language`;
  - else `en`.
  
  On the server it's held in `AsyncLocalStorage`, as `csp.server.ts` holds the nonce. In the browser it comes from the root loader's data.
- **The users table gains `locale varchar(8) NOT NULL DEFAULT 'auto'`,** with values `auto`, `en` and `zh-TW`, kept in the contract.
  - `UpdateProfileInputSchema` gains `'locale?'`.
  - `SessionUserSchema` gains `locale`.
- **`VERDICT_LABEL`** stays English in the contract for the API, the judge and exports. The web shows verdicts through messages.

## Left to the builder

- Key names within the page-prefix rule.
- The order of converting files, as long as each commit keeps every test green.
- Which plain server messages, beyond the student-facing ones above, get keys in this round.
