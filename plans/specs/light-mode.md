# Design: light mode (short)

Approved in conversation on 2026-12-10. Plan 9 (`plans/9-light-mode.md`) will be written from this file.

- **Intent:** personal preference. Each user picks Automatic (the default), Light or Dark on `/settings`, next to Language. Visitors who aren't signed in get Automatic. Automatic follows the system's setting, and keeps following it while the page is open.
- **Goals:**
  - Every colour the site defines gets a light value, in `apps/web/app/styles/app.css` under `:root[data-bs-theme="light"]`. That includes the verdict colours and the `--shiki-*` code colours.
  - `contrast.test.ts` and `verdict-colours.test.ts` check both palettes with the same thresholds.
  - The Monaco editor and code blocks re-colour when the theme changes.
- **No flash:**
  - For Light or Dark, the server renders `data-bs-theme` directly.
  - For Automatic, a small inline script in `<head>` sets it from `matchMedia('(prefers-color-scheme: dark)')` before the body is drawn, and listens for changes. The script carries the request's CSP nonce, like React Router's inline scripts.
  - `<meta name="color-scheme" content="light dark">`.
- **Storage:**
  - the users table gains `theme varchar(8) NOT NULL DEFAULT 'auto'`, with values `auto`, `light` and `dark` in the contract;
  - `UpdateProfileInputSchema` gains `'theme?'`, and `SessionUserSchema` gains `theme`.
- **Non-goals:** re-colouring statement images or PDF pages; a toggle in the header (Settings only); per-page themes.
- **Anti-goals:** a dark flash on a light-mode page load; a light palette that fails the contrast thresholds the dark one meets.
- **Approaches:** one sensible way. Bootstrap already switches palettes by `data-bs-theme`, and the site's colours are CSS variables, so the change is a second set of values plus the setting. Rebuilding the theme system was not considered.
- **Tests that change:**
  - `consistency.test.ts`'s dark-only rule is rewritten to allow exactly two theme writers: the root's attribute and the head script;
  - `root.tsx` no longer hard-codes `dark`.
- **Left to the builder:** the light colour values, within the contrast thresholds; where the theme-change listener for Monaco lives.
