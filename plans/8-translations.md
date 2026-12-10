# Translations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every string the web app shows comes from `apps/web/messages/<locale>.json`, and each user picks their language (Automatic, English or 繁體中文) on the Settings page. The mechanism is built and ready for the owner to translate into `zh-TW`; the implementer writes no Chinese.

**Architecture:**
- **Messages.** Paraglide JS compiles the message files into typed functions (`m.problem_title()`).
- **Choosing the locale on the server.** Each request runs in one locale, held in an `AsyncLocalStorage` store that Paraglide reads.
  - A cookie, `yato_locale`, mirrors a signed-in user's explicit choice.
  - Without it, the browser's `Accept-Language` decides, through a custom strategy that maps any `zh` to `zh-TW`.
  - The root loader corrects the request's locale, and the cookie, from the user's stored choice.
- **In the browser,** a custom strategy reads `<html lang>`, so hydration always matches the server.
- **API errors** can carry a key and parameters, declared in `@yato/contract`. The web translates them when it knows the key.

**Tech Stack:**
- `@inlang/paraglide-js` 3.5.1 and `@inlang/plugin-message-format` 4.6.4, both pinned exactly;
- React Router 8, Hono, `AsyncLocalStorage`, `Intl`;
- Drizzle and ArkType for the stored choice.

**Spec:** `plans/specs/translations.md`. Read it first; this plan doesn't repeat its goals.

**Reference, not a base:** `origin/claude/i18n-support` (commit `ac9440c`) is an earlier, unmerged attempt with one site-wide language chosen by administrators. It's 127 commits behind `master`, so don't merge or rebase it. Read it with `git show ac9440c:<path>`. Its mechanics carry over:
- the Vite and Vitest plugin setup, and the Biome ignore;
- `lib/rich.ts`, for messages with links in them;
- table columns that hold messages and call them at render time;
- plurals as message variants;
- the "no English in code" guard in `styles/consistency.test.ts`.

Its `apps/web/messages/en.json` (428 messages) may be mined for keys and English text where a page hasn't changed since. Its site-wide setting, its `site_settings` table, and its removal of `VERDICT_LABEL` do **not** carry over.

## Global Constraints

- **The implementer writes no Chinese.** The only exception is the language's own name, `繁體中文`, in `LOCALE_NAMES`. `apps/web/messages/zh-TW.json` is `{}` plus the `$schema` line, and stays that way.
- **Locales:** `en` (the base) and `zh-TW`. A stored preference is `auto`, `en` or `zh-TW`.
- **The cookie** is named `yato_locale`, with `Path=/`, `SameSite=Lax`, `Max-Age=31536000`, and `Secure` under the session cookie's rule. Its value is a raw locale (`zh-TW`). It's written by hand, not with React Router's `createCookie`, which encodes values and so wouldn't be readable by Paraglide. No cookie means Automatic.
- **Paraglide's strategy order:** `['custom-page', 'cookie', 'custom-browser', 'baseLocale']`, with `cookieName: 'yato_locale'`.
  - `custom-page` is defined only in the browser.
  - `custom-browser` is defined on the server, where it reads the request's `Accept-Language`.
- **One options object,** `apps/web/paraglide.options.ts`, used by the Vite plugin, the Vitest plugin and the `i18n:compile` script.
- **Message keys** are snake_case and start with their page or area: `nav_`, `ui_`, `time_`, `verdict_`, `problem_`, `problems_`, `submission_`, `contest_`, `board_`, `settings_`, `login_`, `register_`, `admin_`, `error_`.
  - API error messages are `error_<contract key>`.
  - A sentence is one message, with placeholders, never assembled from pieces.
- **`VERDICT_LABEL` stays** in the contract, unchanged. The web shows verdicts through `verdict_*` messages.
- **The compiled output** in `apps/web/app/paraglide/` stays git-ignored (Paraglide writes its own `.gitignore`), and Biome ignores it.
- **Every commit keeps** `pnpm lint`, `pnpm typecheck` and `pnpm test:coverage` green. Raise the coverage thresholds if coverage rose; never lower them.

## Review Focus

- **The page hydrates in the server's language.** A guest whose browser sends `Accept-Language: zh-TW` gets `<html lang="zh-TW">`, and the browser keeps that locale even if `navigator.languages` differs. (Task 2: a unit test of the client strategy, and an e2e step that also fails on a hydration warning in the console.)
- **One shared lab computer.** Student A (`zh-TW`) logs out, and student B (Automatic, English browser) logs in. B must see English, so logout clears the cookie and login sets or clears it from B's own choice. (Task 2: unit tests of `localeCookie`, and the e2e step.)
- **Real `Accept-Language` headers:** `zh-HK`, `zh-Hant-TW`, `zh-Hans-CN;q=0.9`, `zh`, `en-US,zh;q=0.8`, `fr`, `*`, an empty header, and `q=abc`. (Task 2: the `negotiateLocale` table.)
- **An API error the web can't translate:** a key it doesn't know (a newer API), or parameters that don't fit the key's schema. It must show the English message, never a blank or `undefined`. (Task 6 tests.)
- **A translation whose placeholder is misspelt** (`{limitMB}` for `{limitMb}`), including inside a plural variant. `pnpm i18n:check` must fail and name the key. (Task 3 test.)

---

### Task 1: The stored language choice

**Files:**
- Modify: `packages/contract/src/enums.ts`. Add:
  - `LOCALES = ['en', 'zh-TW'] as const` and the type `Locale`;
  - `LOCALE_PREFERENCES = ['auto', ...LOCALES] as const` and the type `LocalePreference`.
- Modify: `packages/contract/src/schemas.ts`.
  - `LocalePreferenceSchema`.
  - `SessionUserSchema` gains `locale: LocalePreferenceSchema`.
  - `UpdateProfileInputSchema` gains `'locale?': LocalePreferenceSchema`.
  - `AdminUserSchema` stops merging `SessionUserSchema` and lists `id`, `username`, `email` and `level` itself, so the admin output doesn't change.
- Modify: `packages/contract/src/schemas.test.ts`
- Modify: `apps/api/src/database/schema.ts`. Add `locale: varchar({ length: 8 }).notNull().default('auto')` to `users`.
- Create: the next free migration in `apps/api/migrations/` via `pnpm db:generate`. That's 0012 if no other plan has landed; plans 1 and 5 use 0012 and 0013.
- Modify: `apps/api/src/common/actor.ts`. `Actor` gains `locale: LocalePreference`, `toActor` copies it, and `GUEST.locale` is `'auto'`.
- Modify: `apps/api/src/modules/user/user.service.ts`. `updateProfile` accepts and saves `locale`.
- Modify: `apps/api/src/modules/auth/session.repository.ts`, if `findUser` selects columns by name.
- Modify: the tests that build `Actor` literals (`grep -rn "level: UserLevel" apps/api/src`).

**Interfaces:**
- Produces:
  - `Locale = 'en' | 'zh-TW'`, `LocalePreference = 'auto' | Locale`, `LOCALES`, `LOCALE_PREFERENCES` and `LocalePreferenceSchema`, all from `@yato/contract`;
  - `auth.me`, `auth.login` (`user`) and `user.updateProfile` return `locale`.

- [ ] **Step 1: Write the failing tests:**
  - `UpdateProfileInputSchema`: it accepts `{ locale: 'zh-TW' }` and `{ locale: 'auto' }`, and rejects `{ locale: 'zh-CN' }`.
  - `SessionUserSchema`: it requires `locale`.
  - `user.service`: `updateProfile(actor, { locale: 'zh-TW' })` returns `locale: 'zh-TW'`, and a later `auth.resolve` of the same session has `locale: 'zh-TW'`.
  - `user.service`: `updateProfile(actor, { nickname: 'x' })` leaves `locale` as it was.
  - `auth.service`: a new account's login returns `user.locale` `'auto'`.
- [ ] **Step 2:** Run `pnpm --filter @yato/contract build && pnpm test`. Expected: the new cases FAIL.
- [ ] **Step 3:** Implement. Run `pnpm db:generate` and check that the migration only adds the column.
- [ ] **Step 4:** Run `pnpm --filter @yato/contract build && pnpm typecheck && pnpm test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(user): store each user's language choice`.

### Task 2: Paraglide, choosing the locale, and the Language setting

**Files:**
- Modify: `apps/web/package.json`.
  - Add the dev dependencies `"@inlang/paraglide-js": "3.5.1"` and `"@inlang/plugin-message-format": "4.6.4"`.
  - Add the script `"i18n:compile": "node scripts/compile-messages.ts"`, and run it first in `typecheck`, as `ac9440c` did.
- Create:
  - `apps/web/project.inlang/settings.json`, as in `ac9440c` with the plugin's new version;
  - `apps/web/messages/en.json`, holding only this task's messages;
  - `apps/web/messages/zh-TW.json`, as `{}` plus the `$schema` line;
  - `apps/web/paraglide.options.ts`, exporting `{ project: './project.inlang', outdir: './app/paraglide', strategy: […], cookieName: 'yato_locale' }`;
  - `apps/web/scripts/compile-messages.ts`, which calls Paraglide's `compile` with those options. Node 26 runs `.ts` files directly, so import the options with their `.ts` extension.
- Modify: `apps/web/vite.config.ts`, `apps/web/vitest.config.ts`, `biome.json`. These follow `ac9440c`, importing the options.
- Create: `apps/web/app/lib/locale.ts`, `apps/web/app/lib/locale.server.ts`, and tests for both
- Modify: `apps/web/app/server.ts`. Add `server.use((c, next) => withLocale(c.req.raw, next))` right after the client-address middleware.
- Modify:
  - `apps/web/app/root.tsx`: the loader calls `useUserLocale`, `headers` passes the loader's `Set-Cookie` through, and the root element is `<html lang={getLocale()}>`;
  - `apps/web/app/lib/session.server.ts`: exports `cookieSecure`;
  - `apps/web/app/routes/login.tsx`, `apps/web/app/routes/logout.ts`.
- Modify: `apps/web/app/routes/settings.tsx`. Add a "Preferences" card with a Language select.
  - The form posts intent `preferences` with `reloadDocument`, so the next page loads in the new language.
  - Plan 9 adds Theme to the same card.
- Modify: `apps/web/app/styles/consistency.test.ts`. The CJK font fallback already exists: `--bs-font-sans-serif` in `app.css` names `Noto Sans TC`, `PingFang TC` and `Microsoft JhengHei` before the Latin fallbacks. Add a test that it still does, so the stack isn't trimmed later.
- Modify: `apps/web/scripts/e2e.mjs`
- Modify: `docs/diving-deeper/operating.md`. Add a "Languages" section: users choose under Settings → Preferences, guests follow their browser, and translations live in `apps/web/messages/` (see its README).

**Interfaces:**
- Consumes: Task 1's `Locale`, `LocalePreference`, `LOCALES`, and `user.locale` from `auth.me` and `auth.login`.
- Produces, in `lib/locale.ts`:
  - `negotiateLocale(acceptLanguage: string | null | undefined): Locale`;
  - `LOCALE_NAMES: Record<Locale, string>`, which is `{ en: 'English', 'zh-TW': '繁體中文' }`;
  - in the browser only, `defineCustomClientStrategy('custom-page', { getLocale: () => document.documentElement.lang || undefined, setLocale: () => undefined })`.
- Produces, in `lib/locale.server.ts`:
  - the server strategy `custom-browser`;
  - `withLocale<T>(request: Request, next: () => Promise<T>): Promise<T>`, which runs `next` with the locale Paraglide resolves for `request`;
  - `useUserLocale(request: Request, preference: LocalePreference): string | undefined`. It sets the current request's locale to `preference`, or for `auto` to `negotiateLocale(Accept-Language)`. It returns a `Set-Cookie` value when the request's `yato_locale` cookie disagrees with `preference`, and `undefined` otherwise.
  - `localeCookie(preference: LocalePreference): string`. It sets the cookie for `en` or `zh-TW`, and clears it (`Max-Age=0`) for `auto`.
- Produces message keys: `settings_preferences`, `settings_language`, `settings_language_auto`, `settings_language_hint` and `settings_preferences_saved`.

- [ ] **Step 1: Write the failing tests.**
  - **`negotiateLocale`,** as a table:
    - `zh-TW`, `zh-HK`, `zh-Hant-TW`, `zh`, `zh-Hans-CN;q=0.9` and `ZH-tw` give `zh-TW`;
    - `en-US,zh;q=0.8` gives `en`, and `fr,zh;q=0.5` gives `zh-TW`;
    - `fr`, `*`, `''`, `undefined` and `en;q=abc` give `en`;
    - `zh;q=0.1,en;q=0.9` gives `en`.
  - **The client strategy,** in a jsdom test: with `<html lang="zh-TW">` and `navigator.languages` faked to `['en-US']`, the runtime's `getLocale()` returns `zh-TW`.
  - **On the server,** in a test with `// @vitest-environment node`, under `withLocale(new Request(url, { headers }), () => getLocale())`:
    - `accept-language: zh-HK` gives `zh-TW`;
    - the same plus `cookie: yato_locale=en` gives `en`;
    - `cookie: yato_locale=xx` gives the `Accept-Language` result.

    This also proves that Paraglide skips the browser-only `custom-page` strategy on the server. If it doesn't, define a server `custom-page` that returns `undefined`.
  - **`localeCookie`:**
    - `localeCookie('zh-TW')` contains `yato_locale=zh-TW`, `Path=/`, `SameSite=Lax` and `Max-Age=31536000`;
    - `localeCookie('auto')` contains `Max-Age=0`.
  - **`useUserLocale`:**
    - preference `zh-TW` with cookie `yato_locale=en` returns `localeCookie('zh-TW')`, and `getLocale()` is `zh-TW` afterwards;
    - preference `auto` with cookie `yato_locale=en` returns the clearing cookie, and `getLocale()` follows `Accept-Language`;
    - a matching cookie returns `undefined`.
  - **The settings action:** intent `preferences` with `locale=zh-TW` calls `updateProfile({ locale: 'zh-TW' })` and redirects to `/settings` with `localeCookie('zh-TW')`. It follows the route-test pattern already used for actions in `apps/web/app`; if there's none, test the cookie helper and leave the route to e2e.
  - **e2e** (`scripts/e2e.mjs`):
    - A browser context with `locale: 'zh-TW'` loads `/` as a guest. `html[lang]` is `zh-TW`, and the console has no `Hydration` errors.
    - Signed in, in an English context, choosing 繁體中文 under Settings → Preferences gives `html[lang=zh-TW]` after the reload. The text stays English, since `zh-TW.json` is empty.
    - Choosing Automatic again gives `html[lang=en]`.
    - After choosing 繁體中文 again and logging out, the `yato_locale` cookie is gone and `/` is `html[lang=en]`.
  - **The font stack:** `--bs-font-sans-serif` in `app.css` contains `"Noto Sans TC"`, `"PingFang TC"` and `"Microsoft JhengHei"`. This passes today; it guards the fallback.
- [ ] **Step 2:** Run `pnpm test`. Expected: the new tests FAIL, except the font-stack guard.
- [ ] **Step 3:** Implement.
  - **The store:** as `ac9440c`'s `locale.server.ts` did, create an `AsyncLocalStorage<{ locale?: Locale }>` and pass it to the runtime's `overwriteServerAsyncLocalStorage`. Resolve with the runtime's `extractLocaleFromRequest`.
  - **The login action** appends `localeCookie(result.data.user.locale)` next to the session cookie.
  - **The logout action** appends `localeCookie('auto')`.
- [ ] **Step 4:** Run `pnpm lint && pnpm typecheck && pnpm test`. Then build and start the production stack (`sh docker/prod.sh`) and run `pnpm test:e2e`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(web): each user's language, chosen in Settings`.

### Task 3: The translator's tools and guide

**Files:**
- Create: `apps/web/scripts/i18n.ts`, exporting pure functions plus a command-line entry (`node scripts/i18n.ts check|todo`), and `apps/web/scripts/i18n.test.ts`
- Modify: `apps/web/package.json` (`i18n:check`, `i18n:todo`), the root `package.json` (`"i18n:check": "pnpm --filter @yato/web i18n:check"` and the same for `i18n:todo`), and `.github/workflows/ci.yaml` (`- run: pnpm i18n:check` after `pnpm lint`)
- Create: `apps/web/messages/README.md`
- Create: `apps/web/app/lib/messages.test.ts`

**Interfaces:**
- Produces, in `scripts/i18n.ts`:
  - `placeholders(message: unknown): string[]`: the sorted, de-duplicated `{name}` placeholders in a message. That's a string, or the message format's variant array, where it looks through every `match` text and `input` declaration.
  - `compareLocale(en: Record<string, unknown>, other: Record<string, unknown>): { unknown: string[]; mismatched: string[]; missing: string[] }`. Keys starting with `$` are ignored.
  - `usages(key: string, sources: Map<string, string>): string[]`: the files whose text contains `m.<key>(`, `m['<key>']` or `error_<key minus 'error_'>`.
- `check` exits 1 when any locale has `unknown` or `mismatched` keys, printing them. It prints `missing` counts without failing.
- `todo [locale]` (default `zh-TW`) prints one block per missing key: the key, the English text, and its usages.

- [ ] **Step 1: Write the failing tests:**
  - `placeholders('Up to {limitMb} MB, {limitMb} max')` is `['limitMb']`. A variant message with `input count` and match texts `{count} problem` and `{count} problems` gives `['count']`.
  - `compareLocale`:
    - `{ a: 'x {n}' }` against `{ a: 'y {N}' }` gives `mismatched: ['a']`;
    - against `{ b: 'z' }` it gives `unknown: ['b']` and `missing: ['a']`;
    - a variant translation whose `one` text uses `{cnt}` is `mismatched`.
  - `messages.test.ts`:
    - `project.inlang/settings.json`'s `locales` equal the contract's `LOCALES`;
    - `zh-TW.json` has no key other than `$schema`, which guards the "no Chinese" rule until the owner starts translating;
    - `pnpm i18n:check`'s comparison passes for every file in `messages/`.
- [ ] **Step 2:** Run `pnpm test`. Expected: FAIL.
- [ ] **Step 3: Implement,** and write `messages/README.md` covering:
  1. **The files:** `en.json` is the source, and `zh-TW.json` holds translations. A key missing from a translation shows in English.
  2. **The order:** student pages first, by prefix (`nav_`, `ui_`, `verdict_`, `time_`, `problem_`, `problems_`, `submission_`, `contest_`, `board_`, `login_`, `register_`, `settings_`, `error_`), then `admin_`.
  3. **Placeholders** (`{limitMb}` stays as written), and **plural variants**, with one copied example from `en.json`. Chinese usually needs only the `other` form.
  4. **`pnpm i18n:todo`** to see what's left and where it's used, and **`pnpm i18n:check`** before committing.
  5. **Checking a translation:** run the dev server, choose 繁體中文 under Settings → Preferences, and visit the pages that `i18n:todo` listed.
  6. **A ready-to-paste prompt** for drafting a first pass with an LLM, to be reviewed before committing. It should ask for Taiwan usage and Traditional characters, keep placeholders and keys unchanged, keep product terms (verdict names such as "Accepted", language names such as "C++17") as the owner decides, return JSON only, and work in batches by prefix.
- [ ] **Step 4:** Run `pnpm test && pnpm i18n:check && pnpm i18n:todo | head`. Expected: PASS, and `todo` lists every key in `en.json`.
- [ ] **Step 5:** Commit `feat(web): i18n:check and i18n:todo for translators`.

### Task 4: Messages in the UI kit, the components, and the shared libraries

**Files:**
- Modify: `apps/web/app/ui/*.tsx`, `apps/web/app/components/*.tsx`, and `apps/web/app/lib/*.ts`. Only files with text a person reads change; `*.server.ts` files whose strings reach pages change too.
- Create: `apps/web/app/lib/rich.ts` (from `ac9440c`) and `apps/web/app/lib/labels.ts`
- Modify: `apps/web/app/lib/time.ts` and `time.test.ts`
- Modify: `apps/web/app/styles/consistency.test.ts`. Add `ac9440c`'s "writes no English into code" test, limited for now to `ui/`, `components/` and `lib/`, with its exemptions (`ui/classes.ts`, `lib/body-limit.server.ts`), plus `lib/locale.ts` for `LOCALE_NAMES`.
- Modify: `apps/web/messages/en.json`

**Interfaces:**
- Consumes: Task 2's runtime (`getLocale`) and messages (`m` from `~/paraglide/messages`).
- Produces:
  - `rich(message, parts): ReactNode`, as in `ac9440c`;
  - `verdictLabel(verdict: Verdict): string`, in `lib/labels.ts`. It's backed by an object literal with one `verdict_*` message per `Verdict` member, so each message is referenced by name;
  - `time.ts` helpers keep their signatures and now read `getLocale()`. Dates go through `Intl.DateTimeFormat(getLocale(), { timeZone })` in the site's time zone, and counts ("3 minutes", "2 days") are plural variants.
  - Numbers shown to readers (scores, counts, sizes) that are formatted today with `toLocaleString` or by hand go through `Intl.NumberFormat(getLocale())`.
  - `ui/` replaces `VERDICT_LABEL[...]` with `verdictLabel(...)`.

- [ ] **Step 1: Write the failing tests:**
  - **The guard test,** limited to `ui/`, `components/` and `lib/`. It fails, listing the current literals.
  - **`labels.test.ts`:** every `Verdict` value has a non-empty `verdictLabel`, and in `en` `verdictLabel(v)` equals `VERDICT_LABEL[v]`.
  - **`time.test.ts`:**
    - the existing expectations still pass under `en`;
    - under `withLocale(<zh-TW request>, …)`, `formatDateTime(d)` (or the existing date helper) equals `new Intl.DateTimeFormat('zh-TW', { …same options, timeZone }).format(d)`;
    - `formatDuration` for 1 minute and 2 minutes uses the singular and plural English forms.
- [ ] **Step 2:** Run `pnpm test`. Expected: FAIL.
- [ ] **Step 3:** Move the strings. Columns defined at module level become functions or hold message functions, so they're read per render (see `ac9440c`'s `data-table.tsx`). Keep the English text identical, so existing tests and screenshots stay valid.
- [ ] **Step 4:** Run `pnpm lint && pnpm typecheck && pnpm test && pnpm i18n:check`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(web): the UI kit and shared text in messages`.

### Task 5: Messages in every page

**Files:**
- Modify: `apps/web/app/root.tsx`, `apps/web/app/routes/*.tsx` and `apps/web/app/routes/*.ts` (`meta` titles and action messages included), and `apps/web/messages/en.json`
- Modify: `apps/web/app/styles/consistency.test.ts`. The guard now covers every source file.
- Modify: `apps/web/app/lib/messages.test.ts`. Add "every English message is used".

**Interfaces:**
- Consumes: Task 4's `rich`, `verdictLabel` and `time.ts`.

- [ ] **Step 1: Write the failing tests:**
  - The guard, widened to all of `apps/web/app`, fails and lists the pages.
  - `messages.test.ts`: every key in `en.json`, except `error_*` (checked in Task 6) and `$schema`, has at least one entry in `usages(key, sources)` across `apps/web/app`.
- [ ] **Step 2:** Run `pnpm test`. Expected: FAIL.
- [ ] **Step 3: Move the strings, in two commits.**
  1. **Student pages and the shell.** Commit `feat(web): student pages in messages`.
     - The shell: `root.tsx`, with the nav and footer.
     - `home`, `problems`, `problem`, `submissions`, `submission`, `contests`, `contest`, `contest-scoreboard`, `boards`, `board`, `user`, `login`, `register` and `settings`.
  2. **Everything else:** the admin and edit pages. Commit `feat(web): admin pages in messages`.

  Keep the English text identical.
- [ ] **Step 4:** Run `pnpm lint && pnpm typecheck && pnpm test && pnpm i18n:check`, then `pnpm test:e2e` against the production stack. Expected: PASS. The e2e script matches English text, which proves nothing changed for English readers.
- [ ] **Step 5:** The two commits above.

### Task 6: Translatable API errors

**Files:**
- Create: `packages/contract/src/errors.ts`, exported from the package index, and `errors.test.ts`
- Modify: `apps/api/src/common/errors.ts`. `DomainError` and each subclass take an optional `detail: ErrorDetail` after the message.
  - `NotFoundError(what)` sets `not_found_<what lower-cased>` when that key exists.
- Modify: `apps/api/src/common/orpc.ts`. `typed(error)` becomes `new ORPCError(error.code, { message: error.message, data: error.detail })`.
- Modify: the throw sites in the table below, and their tests where they assert on the error
- Modify: `apps/web/app/lib/api.server.ts`, in `describe`
- Modify: `apps/web/messages/en.json` and `apps/web/app/lib/messages.test.ts`
- Modify: `docs/reference/contract.md`. Add an "Error keys" section: the `data` shape, and that the English `message` is always present.

**Interfaces:**
- Produces, in the contract:
  - `ERROR_PARAMS`: a record from key to an ArkType object type;
  - `ErrorKey = keyof typeof ERROR_PARAMS`;
  - `ErrorDetail = { [K in ErrorKey]: { key: K; params: (typeof ERROR_PARAMS)[K]['infer'] } }[ErrorKey]`;
  - `ErrorDataSchema = type({ key: 'string', params: 'Record<string, string | number>' })`;
  - `errorDetail(data: unknown): ErrorDetail | undefined`, which returns the detail only when the key is known and its params pass that key's schema.
- Web messages are `error_<key>`, and their placeholders are exactly the key's parameter names.

The keys, the messages they replace, and their parameters:

| Key | Thrown in | Parameters |
|---|---|---|
| `login_wrong_credentials` | `auth.service.ts`, "Wrong e-mail, username or password" | — |
| `login_banned` | `auth.service.ts` | — |
| `login_wrong_computer` | `auth.service.ts`, "assigned computer" | — |
| `login_password_changed` | `auth.service.ts`, "has just been changed" | — |
| `login_too_many` | `auth-limits.ts`, "Too many login attempts" | `minutes: number` |
| `too_many_attempts` | `auth-limits.ts`, "Too many attempts" | `minutes: number` |
| `register_email_taken`, `register_username_taken` | `auth.service.ts`, "This ${taken} is already registered" | — |
| `register_taken` | `auth.service.ts`, "This e-mail or username" | — |
| `register_too_many` | `auth-limits.ts`, "Too many accounts were registered" | `minutes: number` |
| `settings_wrong_password` | `user.service.ts`, "The current password is wrong" | — |
| `submit_closed` | `submission.service.ts` | — |
| `submit_language_not_allowed` | `submission.service.ts` | `language: string`, `allowed: string` (language names stay as they are) |
| `submit_too_soon` | `submission.service.ts`, `tooSoonMessage` | `interval: number`, `wait: number` |
| `submission_forbidden`, `submission_frozen` | `submission.service.ts` | — |
| `contest_already_registered`, `contest_ended`, `contest_wrong_password`, `contest_registration_closed`, `contest_scoreboard_closed` | `contest/*.ts` | — |
| `problem_forbidden` | `problem.service.ts`, "You may not view this problem" | — |
| `not_found_problem`, `not_found_submission`, `not_found_contest`, `not_found_user` | `NotFoundError` | — |

The rate-limit helpers (`inMinutes`, `tooSoonMessage`) keep building the English message. They also return the numbers for `params`.

- [ ] **Step 1: Write the failing tests:**
  - **`errors.test.ts` (contract):**
    - `errorDetail({ key: 'login_too_many', params: { minutes: 3 } })` returns it;
    - `errorDetail({ key: 'nope', params: {} })`, `errorDetail({ key: 'login_too_many', params: { minutes: 'x' } })` and `errorDetail(undefined)` return `undefined`.
  - **API, `orpc` test:** a handler throwing `new ForbiddenError('Wrong contest password', { key: 'contest_wrong_password', params: {} })` reaches an oRPC client as `code: 'FORBIDDEN'`, with that message and `data` `{ key: 'contest_wrong_password', params: {} }`.
  - **API, service tests:** a login with a wrong password rejects with `detail.key` `login_wrong_credentials`; a second submission within the interval has `submit_too_soon` with numeric `interval` and `wait`.
  - **Web, `api.server.test.ts`, `describe`:**
    - a known key gives `m.error_<key>(params)`;
    - an unknown key, or params of the wrong type, gives `error.message`;
    - `data.issues` still wins, as today.
  - **Web, `messages.test.ts`:** for every `ErrorKey`, `en.json` has `error_<key>`, and its `placeholders` equal the sorted keys of that key's parameter schema (`ERROR_PARAMS[key].props` or equivalent).
- [ ] **Step 2:** Run `pnpm --filter @yato/contract build && pnpm test`. Expected: FAIL.
- [ ] **Step 3:** Implement. Each `error_*` English message reads as the API's English message does today; use plural variants for `minutes` and `wait`.
- [ ] **Step 4:** Run `pnpm --filter @yato/contract build && pnpm lint && pnpm typecheck && pnpm test:coverage && pnpm i18n:check`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: translatable API errors for the pages students use`.
