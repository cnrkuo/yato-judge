# PDF Statements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A problem's statement can be an uploaded PDF instead of Markdown, drawn on the problem page by a PDF renderer.

**Architecture:**
- A nullable `statement_pdf` column names one of the problem's attachments. The API accepts only an existing `.pdf` attachment there, and clears the column when that attachment is deleted.
- When the column is set, the problem page shows the PDF in the statement's place. `react-pdf` (pdf.js) draws every page in the page itself, with no `<iframe>`, so the site's framing headers stay as they are.
- The renderer is a `.client` module loaded on demand, like the Monaco editor. Until it loads, or if it fails, the card shows a link to the PDF.

**Tech Stack:** Drizzle/Postgres, ArkType + oRPC contract, NestJS, React Router, `react-pdf` 11.1.0 (`pdfjs-dist` 6.5.438), `vite-plugin-static-copy` 4.1.1, Vitest, Playwright.

**Spec:** the owner's words: "the ability to upload PDF files instead of markdown documents as statements. For those problems, the markdown statement would become a section rendered by a PDF renderer, e.g. @react-pdf-viewer/core." Decisions taken from them:
- **A PDF replaces the Markdown on the problem page.** The Markdown text is kept but not shown, so removing the PDF brings it back.
- **Renderer: `react-pdf`, not `@react-pdf-viewer/core`.** The latter's last release was 3.12.0, in March 2023. It needs `pdfjs-dist` 2 or 3, and every version before 4.2.67 has CVE-2024-4367, where a crafted PDF runs JavaScript. `react-pdf` 11.1.0 (November 2026) targets React 19, which this app uses, and pins `pdfjs-dist` 6.5.438.
- **The PDF is stored as one of the problem's attachments.** It gets the attachment route, the 32 MB limit, the file-name rule and the statement's visibility, with no new access path. It stays in the attachments list, so solvers can also download it.
- **The editor has its own "PDF statement" card.** Uploading a PDF there adds it as an attachment and makes it the statement in one step. "Use the Markdown statement" clears the column and keeps the file.

## Global Constraints

- Every user-visible change gets a matching update in `docs/` (AGENTS.md).
- Runtime shapes live only in `packages/contract`. Build it after changing it: `pnpm --filter @yato/contract build`.
- Pages write no class names: new markup goes into the UI kit (`apps/web/app/ui/`). Classes live in `ui/classes.ts` and the CSS in `styles/app.css`, prefixed `oj-`; `app/styles/consistency.test.ts` enforces this.
- `pdfjs-dist` is a direct dependency of `@yato/web` at exactly the version `react-pdf` pins (`6.5.438`), with no range.
- pdf.js and its resources (worker, character maps, standard fonts, wasm decoders, ICC profiles) are served from this site. The CSP in `apps/web/app/lib/csp.server.ts` doesn't change: no CDN host and no `'unsafe-eval'`.
- The PDF is fetched only through `/problems/:id/attachments/:name`, which goes through `api.problem.getAttachment` and its visibility check.
- Coverage thresholds in `vitest.config.ts` are never lowered.

## Review Focus

- **The PDF attachment is deleted.** The problem falls back to its Markdown statement and never shows a broken viewer. (Task 2 test.)
- **The PDF can't be shown:** the visitor may not read it (403), the file is corrupt, or scripts failed to load. The card says so and keeps the link; it is never blank. (Task 3 test.)
- **Different `pdfjs-dist` versions.** If a dependency bump moves `react-pdf`'s pinned `pdfjs-dist` away from the app's direct one, pdf.js fails at runtime with "API version does not match Worker version". A unit test compares the two. (Task 3 test.)
- **A Chinese, Japanese or Korean PDF, or one without embedded fonts.** pdf.js fetches character maps and standard fonts from `/pdfjs/`. The build must contain them, and the e2e check fails if any `/pdfjs/` request fails. (Task 3 build check, Task 4 e2e.)
- **A file named `Statement.PDF`.** The extension check ignores case. (Task 2 test.)

---

### Task 1: Contract and column

**Files:**
- Modify: `apps/api/src/database/schema.ts` (`problems` table)
- Create: `apps/api/migrations/0012_statement_pdf.sql`, generated with the matching `meta/` snapshot
- Modify: `packages/contract/src/schemas.ts` (`ProblemSchema`, `ProblemUpdateInputSchema`)
- Test: `packages/contract/src/schemas.test.ts`

**Interfaces:**
- Produces:
  - DB column `problems.statementPdf: varchar(64) | null`, default null.
  - `ProblemSchema.statementPdf: 'string | null'`: the name of the attachment shown as the statement, or null for Markdown.
  - `ProblemUpdateInputSchema['statementPdf?']: AttachmentNameSchema.or('null')`.

- [ ] **Step 1: Write the failing test** in `schemas.test.ts`:
  - `ProblemUpdateInputSchema({ id: 1, statementPdf: null })` equals `{ id: 1, statementPdf: null }`;
  - `{ id: 1, statementPdf: 'a.pdf' }` is kept as is;
  - `{ id: 1, statementPdf: '../x.pdf' }` is an instance of `type.errors`.
- [ ] **Step 2:** Run `pnpm --filter @yato/contract test`. Expected: FAIL. The key is undeclared, so it gets deleted.
- [ ] **Step 3:** Add the two schema fields.
  - Add `statementPdf: varchar({ length: 64 })` (nullable) to `problems`.
  - Run `pnpm --filter @yato/api exec drizzle-kit generate --name statement_pdf`.
  - Expected SQL: `ALTER TABLE "problems" ADD COLUMN "statement_pdf" varchar(64);`
- [ ] **Step 4:** Run `pnpm --filter @yato/contract test && pnpm --filter @yato/contract build`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(contract): a problem's PDF statement`.

### Task 2: API rules

**Files:**
- Modify: `apps/api/src/modules/problem/problem.service.ts` (`update`, `get`)
- Modify: `apps/api/src/modules/problem/attachment.service.ts` (`delete`)
- Test: `apps/api/src/modules/problem/problem.service.test.ts`, `attachment.service.test.ts`

**Interfaces:**
- Consumes: Task 1's column and fields; `ProblemRepository.hasAttachment(problemId, name): Promise<boolean>`; `ProblemRepository.update(id, patch)`.
- Produces:
  - `ProblemService.get` returns `statementPdf`.
  - `ProblemService.update` rejects a bad `statementPdf` with `BadRequestError('The PDF statement must be one of the problem\'s PDF attachments')`.
  - `AttachmentService.delete` sets `statementPdf` to null when it named the deleted file.

- [ ] **Step 1: Write the failing tests.**
  - `describe('ProblemService PDF statement')`:
    - `update(admin, 7, { statementPdf: 'figure.png' })` rejects with `BadRequestError`.
    - `{ statementPdf: 'missing.pdf' }`, with `hasAttachment` resolving false, rejects with `BadRequestError`.
    - `{ statementPdf: 'Statement.PDF' }`, with `hasAttachment` resolving true, calls `update` with `statementPdf: 'Statement.PDF'`.
    - `{ statementPdf: null }` passes null through without calling `hasAttachment`.
    - `get` returns `statementPdf`.
  - In `attachment.service.test.ts`:
    - deleting `'s.pdf'` from a problem whose `statementPdf` is `'s.pdf'` calls `problems.update(7, { statementPdf: null })`;
    - deleting another file doesn't.
- [ ] **Step 2:** Run `pnpm --filter @yato/api exec vitest run src/modules/problem`. Expected: FAIL.
- [ ] **Step 3:** Implement.
  - The extension check is `/\.pdf$/i`.
  - In `delete`, `editable()` returns `{ problem, owner }`. Compare `problem.statementPdf === name` after the attachment row is deleted.
- [ ] **Step 4:** Rerun the tests. Expected: PASS. Then run `pnpm --filter @yato/api exec tsc -p tsconfig.json --noEmit`.
- [ ] **Step 5:** Commit `feat(api): a PDF attachment can be a problem's statement`.

### Task 3: The PDF viewer in the UI kit

**Files:**
- Modify: `apps/web/package.json`. Add `"react-pdf": "11.1.0"` and `"pdfjs-dist": "6.5.438"` to dependencies, and `"vite-plugin-static-copy": "4.1.1"` to devDependencies, then run `pnpm install`.
- Modify: `apps/web/vite.config.ts`. Add `viteStaticCopy({ targets: [{ src: 'node_modules/pdfjs-dist/{cmaps,standard_fonts,wasm,iccs}', dest: 'pdfjs' }] })`, which copies to `build/client/pdfjs/…` and serves `/pdfjs/…` in dev.
- Create: `apps/web/app/ui/pdf-viewer.client.tsx`, `apps/web/app/ui/pdf.tsx`
- Modify: `apps/web/app/ui/classes.ts` (a `pdf` group), `apps/web/app/styles/app.css`
- Test: `apps/web/app/ui/pdf.test.tsx` (`// @vitest-environment jsdom`)

**Interfaces:**
- Produces:
  - `PdfViewer({ src, title }: { src: string; title: string }): JSX.Element` from `~/ui/pdf`.
    - It always renders a link "Open the PDF" to `src`.
    - Once mounted in the browser, it lazy-loads the pages.
    - If they report an error, it shows "The PDF could not be shown here." with the link.
  - `default function PdfPages({ src, onError }: { src: string; onError: () => void })` in `pdf-viewer.client.tsx`.
    - It sets `pdfjs.GlobalWorkerOptions.workerSrc` from `import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'`.
    - It keeps one module-level `options` object, with `cMapUrl: '/pdfjs/cmaps/'`, `standardFontDataUrl: '/pdfjs/standard_fonts/'`, `wasmUrl: '/pdfjs/wasm/'` and `iccUrl: '/pdfjs/iccs/'`. Drop any key that pdf.js 6.5's `DocumentInitParameters` type doesn't declare; typecheck tells.
    - It renders every page with `<Page width={w} className={pdf.page} />` and keeps the text and annotation layers, importing `react-pdf/dist/Page/TextLayer.css` and `AnnotationLayer.css`. `w` is the container width from a `ResizeObserver`.
    - It calls `onError` from `<Document onLoadError>`.
  - `pdf` classes: `{ viewer: 'oj-pdf', page: 'oj-pdf-page' }`. CSS:
    - `.oj-pdf { display: flex; flex-direction: column; gap: 1rem; }`
    - `.oj-pdf-page { border: var(--bs-border-width) solid var(--bs-border-color); max-width: 100%; overflow: hidden; }`

- [ ] **Step 1: Write the failing tests** in `pdf.test.tsx`. Mock `./pdf-viewer.client` with a fake default export, as `code-input.test.tsx` mocks Monaco. The fake renders `<canvas data-testid="pdf-page" />`, or calls `onError` when `src` ends in `broken.pdf`.
  - `renderToString(<PdfViewer src="/problems/1/attachments/s.pdf" title="A" />)` contains `href="/problems/1/attachments/s.pdf"` and `Open the PDF`, and no `<canvas`.
  - Rendered in jsdom, `await screen.findByTestId('pdf-page')` succeeds.
  - With `src="/x/broken.pdf"`, `await screen.findByText('The PDF could not be shown here.')` succeeds, and the link is still there.
  - **`pdfjs-dist` is pinned to react-pdf's:**
    - read `apps/web/package.json` and `node_modules/react-pdf/package.json` (resolved from `apps/web`) with `readFileSync`;
    - expect `web.dependencies['pdfjs-dist']` to be `reactPdf.dependencies['pdfjs-dist']`.
- [ ] **Step 2:** Run `pnpm --filter @yato/web exec vitest run app/ui/pdf.test.tsx`. Expected: FAIL, since `~/ui/pdf` doesn't exist.
- [ ] **Step 3: Implement.**
  - `PdfViewer` tracks `mounted` with `useState(false)` and a `useEffect` that sets it.
  - After mounting, it renders `<Suspense>` around `lazy(() => import('./pdf-viewer.client'))`. The lazy component is created once, at module level.
  - It wraps everything in `<figure className={pdf.viewer} aria-label={title}>`.
- [ ] **Step 4:** Rerun the test. Expected: PASS.
- [ ] **Step 5:** Run `pnpm --filter @yato/web build`, then `ls apps/web/build/client/pdfjs/cmaps/UniGB-UCS2-H.bcmap apps/web/build/client/pdfjs/standard_fonts/FoxitSans.pfb`. Expected: both exist. The server must never evaluate pdf.js: the `renderToString` test above covers that, and the e2e run in Task 4 starts the built server.
- [ ] **Step 6:** Commit `feat(web): a PDF viewer in the UI kit`.

### Task 4: The problem page, the editor, e2e and docs

**Files:**
- Modify: `apps/web/app/routes/problem.tsx` (loader and statement card)
- Modify: `apps/web/app/routes/problem-edit.tsx` (new card, intents `STATEMENT_PDF: 'statement-pdf'` and `STATEMENT_MARKDOWN: 'statement-markdown'`, section `'pdf'`)
- Modify: `apps/web/scripts/e2e.mjs`
- Modify: `docs/diving-deeper/authoring-problems.md` (a "PDF statements" section)
- Test: `apps/web/app/routes/problem-page.test.tsx` (create it if missing, following `submission-page.test.tsx`)

**Interfaces:**
- Consumes: `problem.statementPdf` (Task 1), `PdfViewer` (Task 3), `api.problem.uploadAttachment` and `api.problem.update`.

- [ ] **Step 1: Write the failing test:**
  - The problem page with `statementPdf: 's.pdf'` renders `PdfViewer` with `src="/problems/1/attachments/s.pdf"`, not the Markdown;
  - with `statementPdf: null`, it renders the Markdown as today.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **Problem page:** the loader skips `renderMarkdown` when `statementPdf` is set. The card renders `<PdfViewer src=… title={`${problem.title} (statement)`} />`.
  - **Editor card:** add a card titled "PDF statement" after "Statement and settings". It's a separate `<Form>`, since forms can't nest. It shows either:
    - with no PDF: a file input `aria-label="PDF statement"` with `accept="application/pdf,.pdf"`, and a button "Use this PDF" (not "Upload": the e2e attachment step clicks the first "Upload" button);
    - with a PDF: its name, linked, and a button "Use the Markdown statement".
  - **`STATEMENT_PDF` intent:**
    - refuse a missing or empty file with "Choose a PDF first", and a name not ending in `.pdf` (case-insensitive) with "The statement must be a PDF";
    - call `uploadAttachment`, then `update({ id, statementPdf: name })`;
    - report "Uploaded <name>; it is now the statement."
  - **`STATEMENT_MARKDOWN` intent:** call `update({ id, statementPdf: null })` and report "The Markdown statement is shown again."
  - **Statement field hint:** while a PDF is set, it adds: "Hidden while the PDF statement is in use."
  - **e2e:** after the attachment step:
    - collect failed responses whose URL contains `/pdfjs/`;
    - upload `statement.pdf`, built by `minimalPdf('A + B')` (below);
    - click "Use this PDF", then wait for "it is now the statement";
    - open the problem page and wait for `figure canvas`;
    - `check` that no `/pdfjs/` response failed and that the Markdown statement text is gone.
  - **Docs:** how to upload, what solvers see, that the Markdown is kept, and that deleting the attachment brings the Markdown back.

  The PDF fixture, in `e2e.mjs` (pdf.js must read it without repairing the cross-reference table):

  ```js
  /** A one-page PDF showing `text` in Helvetica, which pdf.js draws with its standard fonts. */
  function minimalPdf(text) {
    const objects = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
      null, // content stream, below
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ];
    const stream = `BT /F1 24 Tf 72 72 Td (${text}) Tj ET`;
    objects[3] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
    let body = '%PDF-1.4\n';
    const offsets = objects.map((object, i) => {
      const offset = body.length;
      body += `${i + 1} 0 obj\n${object}\nendobj\n`;
      return offset;
    });
    const xref = body.length;
    body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    body += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
    body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(body, 'latin1');
  }
  ```
- [ ] **Step 4:** Run `pnpm lint && pnpm typecheck && pnpm test`. Expected: all pass, including `consistency.test.ts`. Then bring up the stack with `sh docker/prod.sh` and run `pnpm test:e2e`. Expected: the new checks pass, along with "no script errors in the browser".
- [ ] **Step 5:** Commit `feat(web): PDF statements on the problem page`.
