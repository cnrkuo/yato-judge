# Light Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each user picks Automatic (the default), Light or Dark under Settings → Preferences. Guests get Automatic, which follows the system's setting live. Every colour has a light value that meets the same contrast thresholds as the dark one.

**Architecture:**
- **Colours.** Bootstrap already switches palettes on `data-bs-theme`, so `app.css` is restructured into:
  - one `:root` block for everything that isn't a colour;
  - one colour block per palette, `:root[data-bs-theme="dark"]` and `:root[data-bs-theme="light"]`.

  Component rules only refer to those variables.
- **Rendering.** The server renders the user's Light or Dark choice directly. For Automatic, a nonce-carrying inline script in `<head>` sets the attribute from `matchMedia` before the body is drawn, and keeps it in sync.
- **Code.** Code blocks re-colour by themselves, since their colours are CSS variables. The Monaco editor watches the attribute and switches to the matching theme.

**Tech Stack:** Bootstrap 5 colour modes, CSS custom properties, `matchMedia`, `MutationObserver`, Monaco with `@shikijs/monaco`, Drizzle and ArkType for the stored choice.

**Spec:** `plans/specs/light-mode.md`. Read it first; this plan doesn't repeat its goals.

## Global Constraints

- **Preferences:** `auto`, `light` and `dark`. **Palettes:** `light` and `dark`.
- **Contrast thresholds,** the same in both palettes: 4.5 : 1 for text, including every verdict and syntax colour on its surfaces, and 3 : 1 for control borders. Verdict colours within a palette are distinct, and equally bright within 0.01 OKLab lightness.
- **No colour literal** (hex, `rgb()`, `rgba()`, `hsl()`, `oklch()`) outside the two palette blocks of `app.css`, with two exceptions that suit both palettes:
  - the dialog backdrop's `rgba(0, 0, 0, 0.5)`;
  - the editor's focus ring, `#86b7fe` and `rgba(13, 110, 253, 0.25)`, which is Bootstrap's own.
- **Exactly two places write `data-bs-theme`:** the `<html>` element in `root.tsx`, and `AUTO_THEME_SCRIPT` in `lib/theme.ts`. Only `lib/theme.ts` uses `prefers-color-scheme`.
- **The Settings field** sits in the "Preferences" card that plan 8 adds, next to Language. If plan 8 hasn't landed, create that card with the same form: intent `preferences`, posted with `reloadDocument`.
- **Starting point for the light values:** the dark palette follows GitHub's Primer dark colours (`#0d1117`, `#161b22`, `#21262d`), so start the light one from Primer light (`#ffffff`, `#f6f8fa`, …). The thresholds decide the final values.
- **Every commit keeps** `pnpm lint`, `pnpm typecheck` and `pnpm test:coverage` green. Raise the coverage thresholds if coverage rose; never lower them.

## Review Focus

- **A dark flash on load** for a guest whose system is light: `data-bs-theme` must be `light` before first paint, and the script must not be blocked by the CSP. (Task 3 e2e: the attribute at `domcontentloaded`, and no CSP errors in the console.)
- **The system switching to dark while the page is open:** Automatic follows it, and so does the Monaco editor. (Task 3 unit test of the script's `change` listener, and the Task 4 e2e step with `page.emulateMedia`.)
- **The non-colour settings** (fonts, corner radii) that now live in the dark block. Light mode must keep JetBrains Mono and the CJK font stack. (Task 2 test: the font and radius declarations are in a bare `:root` block, not a palette block.)
- **`--x-rgb` companions** (`--bs-body-bg-rgb`, …) that Bootstrap uses for translucent fills. Each must equal its hex twin in both palettes, or translucent surfaces keep the old palette's tint. (Task 2 test.)
- **A user who chose Light or Dark:** no script is sent, and the attribute is fixed regardless of the system setting. (Task 3 test.)

---

### Task 1: The stored theme choice

**Files:**
- Modify: `packages/contract/src/enums.ts`. Add `THEME_PREFERENCES = ['auto', 'light', 'dark'] as const` and the type `ThemePreference`.
- Modify: `packages/contract/src/schemas.ts`.
  - `ThemePreferenceSchema`.
  - `SessionUserSchema` gains `theme`.
  - `UpdateProfileInputSchema` gains `'theme?'`.
  - If `AdminUserSchema` still merges `SessionUserSchema` (plan 8 changes that), make it list its own fields, so the admin output doesn't change.
- Modify: `packages/contract/src/schemas.test.ts`
- Modify: `apps/api/src/database/schema.ts`. Add `theme: varchar({ length: 8 }).notNull().default('auto')` to `users`.
- Create: the next free migration in `apps/api/migrations/`, via `pnpm db:generate`.
- Modify: `apps/api/src/common/actor.ts`. `Actor.theme`, `toActor` copies it, and `GUEST.theme` is `'auto'`.
- Modify: `apps/api/src/modules/user/user.service.ts`. `updateProfile` saves `theme`.
- Modify: `apps/api/src/modules/auth/session.repository.ts`, if `findUser` names its columns, and the test files with `Actor` literals.

**Interfaces:**
- Produces: `ThemePreference = 'auto' | 'light' | 'dark'`, `THEME_PREFERENCES` and `ThemePreferenceSchema` from `@yato/contract`. `auth.me` and `user.updateProfile` return `theme`.

- [ ] **Step 1: Write the failing tests:**
  - `UpdateProfileInputSchema` accepts `{ theme: 'light' }` and rejects `{ theme: 'sepia' }`.
  - `updateProfile(actor, { theme: 'light' })` returns `theme: 'light'`, and a later `auth.resolve` of the session has it too.
  - `updateProfile(actor, { nickname: 'x' })` leaves `theme` unchanged.
  - A new account has `theme: 'auto'`.
- [ ] **Step 2:** Run `pnpm --filter @yato/contract build && pnpm test`. Expected: FAIL.
- [ ] **Step 3:** Implement. Check that the generated migration only adds the column.
- [ ] **Step 4:** Run `pnpm --filter @yato/contract build && pnpm typecheck && pnpm test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(user): store each user's theme choice`.

### Task 2: The light palette

**Files:**
- Modify: `apps/web/app/styles/app.css`.
  - Move the font stacks and radii from the dark block into a bare `:root` block.
  - Move `.oj-btn-primary`'s six colours into the palette blocks as `--oj-primary-bg`, `--oj-primary-hover-bg` and `--oj-primary-active-bg`. The border colours reuse the same three variables.
  - Move `.oj-code`'s six `--shiki-token-*` literals into the palette blocks. `.oj-code` keeps its `var(...)` lines.
  - Add `:root[data-bs-theme="light"]` with a value for every custom property that the dark block defines.
- Modify: `apps/web/app/styles/contrast.test.ts` and `apps/web/app/styles/verdict-colours.test.ts`. Both check both palettes.
- Modify: `apps/web/app/styles/consistency.test.ts`. In "is dark mode only", drop the `data-bs-theme=light` ban for `app.css` only, so the root and script half still stands until Task 3. Add the colour-literal rule from Global Constraints.
- Modify: `apps/web/scripts/audit-contrast.mjs`. Each crawl runs twice, in contexts with `colorScheme: 'light'` and `colorScheme: 'dark'`, and the report names the scheme. For the signed-in crawl, `AUDIT_USER` should be on Automatic; say so in the header comment.

**Interfaces:**
- Produces, in the tests:
  - `paletteVars(palette: 'light' | 'dark'): Record<string, string>`:
    - for `dark`: Bootstrap's `:root,[data-bs-theme=light]` block, then its `[data-bs-theme=dark]` block, then `app.css`'s bare `:root` and its dark block;
    - for `light`: Bootstrap's root and light block, then `app.css`'s `:root` and its light block.
  - `scoped(selector: RegExp, palette)`: that palette's variables plus the component block's.
  - `colourOf(kind, palette)`, in `verdict-colours.test.ts`, reads `--oj-verdict-<kind>` from that palette's block.

- [ ] **Step 1: Write the failing tests:**
  - Every existing `contrast.test.ts` case runs under `describe.each(['dark', 'light'])`. "reads the … palette" checks `--bs-body-bg` in each: `#0d1117` for dark, and the light block's own value for light.
  - `verdict-colours.test.ts`'s "equally bright" and "distinct" run for both palettes, with 9 kinds each.
  - **Same names:** both palette blocks define the same set of custom-property names.
  - **Non-colour values aren't per palette:** `--bs-font-sans-serif`, `--bs-font-monospace` and `--bs-border-radius*` sit in the bare `:root` block, and neither palette block has them.
  - **`-rgb` companions:** in each palette block, every `--name-rgb: r, g, b` equals the `--name` hex beside it.
  - **Colour literals:** outside the two palette blocks, `app.css` has none except the allowed three.
- [ ] **Step 2:** Run `pnpm test`. Expected: FAIL. There's no light block yet.
- [ ] **Step 3:** Restructure `app.css`, then choose the light values until the tests pass. The dark values don't change; the dark half of every test passing as before proves it.
- [ ] **Step 4:** Run `pnpm lint && pnpm test`. Then, with the dev server running, `pnpm --filter @yato/web audit:contrast`. Light pages can't be reached yet, since nothing sets `light`, so the light crawl is checked in Task 3. Expected: PASS for dark.
- [ ] **Step 5:** Commit `feat(web): a light palette that meets the contrast thresholds`.

### Task 3: Applying the theme

**Files:**
- Create: `apps/web/app/lib/theme.ts`, `apps/web/app/lib/theme.test.ts`
- Modify: `apps/web/app/root.tsx`.
  - The loader also returns `theme: user?.theme ?? 'auto'` and `nonce: currentNonce()`. The loader runs inside the security-headers middleware's `withNonce`.
  - `Layout` reads them with `useRouteLoaderData('root')`, defaulting to `'auto'` on error pages.
  - The `<html>` element becomes `<html lang=… data-bs-theme={initialPalette(theme)} suppressHydrationWarning>`. The script may change the attribute before React hydrates.
  - In `<head>`: `<meta name="color-scheme" content="light dark" />`. When the theme is `auto`, also `<script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: AUTO_THEME_SCRIPT }} />`. Browsers hide nonce values from the DOM, so the nonce attribute would otherwise warn on hydration.
  - Remove the "Dark mode only" comment.
- Modify: `apps/web/app/routes/settings.tsx`. Add a Theme select (Automatic, Light, Dark) to the Preferences card. The `preferences` intent sends `theme` along with any language.
- Modify: `apps/web/app/styles/consistency.test.ts`. Replace "is dark mode only" with "has exactly two theme writers".
- Modify: `apps/web/scripts/e2e.mjs`
- Modify: `docs/diving-deeper/operating.md`. Add a "Light and dark" section: the choice in Settings, Automatic for guests, and statement images and PDFs shown as uploaded.

**Interfaces:**
- Consumes: Task 1's `ThemePreference` and `user.theme`, and Task 2's palette.
- Produces, in `lib/theme.ts`:
  - `type Palette = 'light' | 'dark'`.
  - `initialPalette(preference: ThemePreference): Palette`: the preference itself, or `'dark'` for `'auto'`. The script corrects it before paint.
  - `AUTO_THEME_SCRIPT: string`: a self-contained IIFE. It sets the attribute from `matchMedia('(prefers-color-scheme: dark)').matches` and adds a `change` listener that sets it again.
  - `currentPalette(): Palette`: reads the attribute.
  - `watchPalette(callback: (palette: Palette) => void): () => void`: a `MutationObserver` on `document.documentElement`, with `attributeFilter: ['data-bs-theme']`. It returns the disconnect function.
- Produces message keys if plan 8 has landed: `settings_theme`, `settings_theme_auto`, `settings_theme_light` and `settings_theme_dark`. Otherwise use plain strings.

- [ ] **Step 1: Write the failing tests:**
  - **`theme.test.ts`,** in jsdom:
    - `initialPalette('light')` is `'light'`, `initialPalette('dark')` is `'dark'`, and `initialPalette('auto')` is `'dark'`.
    - Running `AUTO_THEME_SCRIPT` with `new Function(AUTO_THEME_SCRIPT)()` and a stubbed `window.matchMedia` whose `matches` is `false` sets `data-bs-theme="light"`. Firing the stub's `change` listener with `matches: true` sets `dark`.
    - `watchPalette` calls back with `'light'` after `setAttribute('data-bs-theme', 'light')`, and not after its disconnect function runs.
  - **`consistency.test.ts`:**
    - In "has exactly two theme writers", `setAttribute('data-bs-theme'` and `prefers-color-scheme` appear only in `lib/theme.ts`.
    - JSX `data-bs-theme=` appears only in `root.tsx`, where it's an expression, not the literal `"dark"`.
    - `root.tsx` has `content="light dark"`.
  - **e2e:**
    - **A guest with a light system,** in a context with `colorScheme: 'light'`: at `domcontentloaded`, `document.documentElement.dataset.bsTheme` is `light`, and the console has no `Content Security Policy` errors.
    - **The same guest after the system changes,** after `page.emulateMedia({ colorScheme: 'dark' })`: the attribute is `dark` without a reload.
    - **A user who chose Light,** signed in, in a context with `colorScheme: 'dark'`: after choosing Light in Preferences, the attribute is `light` and `document.querySelector('script[nonce]')?.textContent` doesn't contain `prefers-color-scheme`.
    - Choosing Automatic again restores it.
- [ ] **Step 2:** Run `pnpm test`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `pnpm lint && pnpm typecheck && pnpm test`, then `pnpm test:e2e` against the production stack. Then run `pnpm --filter @yato/web audit:contrast` against it, with both schemes. Expected: PASS.
- [ ] **Step 5:** Commit `feat(web): light, dark or automatic, chosen in Settings`.

### Task 4: The code editor follows the palette

**Files:**
- Modify: `apps/web/app/ui/code-editor.client.ts`
- Modify: `apps/web/scripts/e2e.mjs`

**Interfaces:**
- Consumes: Task 3's `currentPalette` and `watchPalette`.
- Produces: Monaco themes named `` `${THEME}-${palette}` `` (`yato-dark`, `yato-light`).
  - Each is built by the existing `editorTheme(frame)` the first time that palette is active. It reads computed styles, which then hold that palette's colours.
  - Each is loaded into the Shiki highlighter under its own name and passed to `monaco.editor.defineTheme`. One name per palette avoids Shiki or Monaco keeping cached colours under a reused name.
  - Editors are created with the current palette's theme. While any editor exists, one `watchPalette` subscription defines the other palette's theme if needed and calls `monaco.editor.setTheme`. The last editor to be disposed unsubscribes.

- [ ] **Step 1: Write the failing e2e step.** On a problem page with the code editor, as a guest in a `colorScheme: 'dark'` context:
  - read the background of `.monaco-editor .monaco-editor-background`, then `page.emulateMedia({ colorScheme: 'light' })`;
  - the editor's background now equals the computed `background-color` of the editor's frame (`.oj-editor-host`), and differs from before;
  - one keyword token's colour (`.mtk` spans inside the first line) has changed as well.
- [ ] **Step 2:** Run `pnpm test:e2e`. Expected: FAIL. The editor keeps its first theme.
- [ ] **Step 3:** Implement. `setUpHighlighting` keeps loading the grammars once. Theme creation moves into an `ensureTheme(palette, frame)` that it calls, and the watcher calls it too.
- [ ] **Step 4:** Run `pnpm lint && pnpm typecheck && pnpm test`, then `pnpm test:e2e`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(web): the code editor follows the light or dark palette`.
