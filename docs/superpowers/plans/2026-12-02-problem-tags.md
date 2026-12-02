# Problem Tags Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Administrators tag problems, filter the Problems page by tag, and find problems by title, tag or number (or by similarity to a slot) from the contest editor.

**Architecture:** Tags are a sorted, normalised `varchar(40)[]` column on `problems`. The contract gains tag schemas and two admin-only routes (`problem.tags`, `problem.find`); `problem.list/get/update` carry tags for administrators only. The web app adds a tags field, a tag filter, and a Base UI combobox above the contest form's problems text box that appends `<slot> <id>` lines.

**Tech Stack:** ArkType + oRPC contract, NestJS + Drizzle/Postgres, React Router 8, Base UI 1.9 combobox, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-02-problem-tags-design.md`

## Global Constraints

- Tags are visible only to administrators (`isAdmin(actor)`); everyone else gets `tags: []`, and a `tags` filter from them is a `ForbiddenError`.
- A tag: trimmed, inner whitespace collapsed to one space, lowercased, 1–40 characters, no commas, no control characters; any script.
- At most 20 tags per problem; duplicates dropped; stored sorted (`localeCompare`-free plain `sort()`).
- `problem.find` returns at most 20 problems and only problems `visibleTo(actor)`.
- Pages write no class names of their own: new styling goes into `app/ui/classes.ts` / `app/styles/app.css` (`oj-` prefix), enforced by `app/styles/consistency.test.ts`.
- User-facing text for the contest problems text box calls the first word a "slot", never a "tag".
- Commits end with the session's attribution lines.

## Review Focus

- A student reading `problem.get`, `problem.list`, `problem.tags` or `problem.find`, or sending `tags` to `problem.list`: no tag ever comes back (Task 3 tests).
- Tags typed as `" Dynamic   Programming, dp,DP "`: stored as `["dp", "dynamic programming"]` (Task 1 tests).
- Search text holding `%`, `_` or `\`: matched literally, not as wildcards (Task 2 `likePattern` test).
- A problems text box with blank lines, Windows line breaks, lowercase or multi-letter slots, or malformed lines: slots are still read, malformed lines skipped (Task 5 tests).
- Every letter A–Z already used as a slot: no "new slot" offered rather than a wrong letter (Task 5 test).

---

### Task 1: Tags in the contract

**Files:**
- Modify: `packages/contract/src/schemas.ts` (problem section), `packages/contract/src/contract.ts` (`problem` router)
- Test: `packages/contract/src/schemas.test.ts`

**Interfaces:**
- Produces:
  - `normalizeTag(text: string): string`
  - `splitTags(text: string): string[]`: split on commas, `normalizeTag` each, drop empties, dedupe, sort.
  - `TagSchema` (string → normalised, then 1–40 chars, no `,`, no control chars)
  - `ProblemTagsSchema` (array of `TagSchema`, deduped + sorted after normalising, ≤ 20)
  - `TagCountSchema = { tag: string, problems: number.integer }`
  - `ProblemFindInputSchema = { 'query?': 'string <= 100', 'like?': IdSchema.array() <= 50 }`
  - `FoundProblemSchema = { id, title, contentAccess, tags: string[], shared: number.integer }`
  - `ProblemSummarySchema.tags` and `ProblemSchema.tags`: `string[]`
  - `ProblemUpdateInputSchema['tags?']: ProblemTagsSchema`
  - `contract.problem.list` input adds `'tags?': TagSchema.array() <= 5`
  - `contract.problem.tags: base.output(TagCountSchema.array())`
  - `contract.problem.find: base.input(ProblemFindInputSchema).output(FoundProblemSchema.array())`

- [ ] **Step 1: Write failing tests** in `schemas.test.ts`, `describe('tags')`:
  - `normalizeTag('  Dynamic \t Programming ')` is `'dynamic programming'`; `normalizeTag('迴圈')` is `'迴圈'`.
  - `splitTags(' Dynamic   Programming, dp,DP ,, ')` equals `['dp', 'dynamic programming']`.
  - `accepts(TagSchema, 'a'.repeat(40))` true; `'a'.repeat(41)`, `'a,b'`, `'   '`, `'a\u0007'` false.
  - `ProblemTagsSchema(['B', 'a', 'b'])` equals `['a', 'b']`; 21 distinct tags is an `ArkErrors`.
- [ ] **Step 2:** `pnpm --filter @yato/contract test`: FAIL (not exported).
- [ ] **Step 3:** Implement the schemas and router entries above; `TagSchema` built as `type('string').pipe(normalizeTag).to(...)` with a narrow for commas/control characters.
- [ ] **Step 4:** `pnpm --filter @yato/contract test` and `pnpm --filter @yato/contract build`: PASS.
- [ ] **Step 5:** Commit `feat(contract): problem tags`.

### Task 2: Tags in the database and repository

**Files:**
- Modify: `apps/api/src/database/schema.ts` (`problems.tags`, GIN index `problems_tags_idx`)
- Create: `apps/api/migrations/0009_problem_tags.sql` (via `drizzle-kit generate`, renamed)
- Create: `apps/api/src/common/like.ts`, Test: `apps/api/src/common/like.test.ts`
- Modify: `apps/api/src/modules/problem/problem.repository.ts`

**Interfaces:**
- Produces:
  - `likePattern(text: string): string`: escapes `\`, `%`, `_` and wraps in `%…%`.
  - `ProblemRepository.listVisible(actor, page, filter: { search?: string; tags?: string[]; searchTags: boolean })` → rows gain `tags: string[]`. `search` matches the title, and also any tag when `searchTags`; `tags` keeps problems whose tags contain all of them (`@>`).
  - `ProblemRepository.tagCounts(actor): Promise<{ tag: string; problems: number }[]>`: over problems `visibleTo(actor)`, sorted by tag.
  - `ProblemRepository.find(actor, input: { query?: string; like?: number[] }, limit: number): Promise<{ id; title; contentAccess; tags; shared }[]>`:
    - with `query`, the title or any tag contains it, or the id equals it when it is all digits; `shared` 0; order by id.
    - Otherwise, with `like`: share at least one tag with the union of those problems' tags, excluding them; `shared` = overlap count; order `shared desc, id`.
    - Neither: `[]`.
  - `ProblemPatch` already covers `tags` through `ProblemRow`.

- [ ] **Step 1: Failing test** `like.test.ts`: `likePattern('50%_a\\b')` is `'%50\\%\\_a\\\\b%'`.
- [ ] **Step 2:** `pnpm --filter @yato/api exec vitest run src/common/like.test.ts`: FAIL.
- [ ] **Step 3:** Implement `likePattern`; add the column `tags: varchar({ length: 40 }).array().notNull().default([])` with the GIN index; generate the migration and rename it `0009_problem_tags.sql` (update `meta/_journal.json` tag to match); implement the repository methods. Switch the existing title search to `likePattern`.
- [ ] **Step 4:** Like test PASS; `pnpm --filter @yato/api typecheck` PASS (service call sites updated in Task 3, so do Task 3 before committing if typecheck needs it).
- [ ] **Step 5:** Commit `feat(api): store problem tags` (together with Task 3 if needed for a green typecheck).

### Task 3: Tags in the problem service and controller

**Files:**
- Modify: `apps/api/src/modules/problem/problem.service.ts`, `problem.controller.ts`
- Test: `apps/api/src/modules/problem/problem.service.test.ts`

**Interfaces:**
- Consumes: Task 2's repository methods; Task 1's contract routes.
- Produces: `ProblemService.list(actor, input: PageInput & { search?: string; tags?: string[] })`, `ProblemService.tags(actor)`, `ProblemService.find(actor, input)`; `get` returns `tags`; `update` passes `tags` through. Controller wires `tags` and `find`.

- [ ] **Step 1: Failing tests**, `describe('ProblemService tags')`:
  - `list` as `user` with `tags: ['dp']` rejects with `ForbiddenError`.
  - `list` as `user`: items have `tags: []` even when the repository row has `['dp']`; the repository is called with `searchTags: false`.
  - `list` as `admin`: items keep `['dp']`; the repository gets `searchTags: true`.
  - `get` as `user` on an open problem returns `tags: []`; as `admin` returns the stored tags.
  - `tags` and `find` as `user` reject with `ForbiddenError`; as `admin` they return the repository's result, `find` with limit 20.
- [ ] **Step 2:** `pnpm --filter @yato/api exec vitest run src/modules/problem`: FAIL.
- [ ] **Step 3:** Implement; `requireAdmin` for `tags`/`find`; `ForbiddenError('Only administrators can filter by tag')` for a non-admin `tags` filter.
- [ ] **Step 4:** API tests, typecheck, `pnpm lint`: PASS.
- [ ] **Step 5:** Commit `feat(api): administrators tag and find problems`.

### Task 4: Tags on the problem edit page and the Problems page

**Files:**
- Modify: `apps/web/app/routes/problem-edit.tsx` (Tags field + save), `apps/web/app/routes/problems.tsx` (filter, column, chips)
- Modify: `apps/web/app/lib/params.ts`, Test: `apps/web/app/lib/params.test.ts`
- Modify: `apps/web/app/ui/classes.ts` / `index.tsx` only if a chip needs a kit piece (e.g. `TagChip`).

**Interfaces:**
- Consumes: `splitTags`, `accepts`, `ProblemTagsSchema` (Task 1); `api.problem.tags`, `problem.list` `tags` input.
- Produces: `tagsParam(params: URLSearchParams): string[]` (all `tag` values, `normalizeTag`ged, non-empty, deduped); `withTags(params: URLSearchParams, tags: readonly string[]): string`, a query string with `tag` replaced and `page` dropped.

- [ ] **Step 1: Failing tests** in `params.test.ts`: `tagsParam(new URLSearchParams('tag=DP&tag=&tag=dp&tag=graphs'))` equals `['dp', 'graphs']`; `withTags(new URLSearchParams('q=sum&page=3&tag=dp'), ['dp', 'loops'])` is `'q=sum&tag=dp&tag=loops'`.
- [ ] **Step 2:** `pnpm --filter @yato/web exec vitest run app/lib/params.test.ts`: FAIL.
- [ ] **Step 3:** Implement the helpers.
  - **Problem edit:** a "Tags" `<input name="tags">` holding `tags.join(', ')`, with the hint "Only administrators see tags. Separate them with commas." Saving runs `splitTags`, and if `!accepts(ProblemTagsSchema, …)` fails with "Tags must be at most 40 characters each, and at most 20 per problem".
  - **Problems page:** sends `tags` only when non-empty. For admins it adds:
    - a "Tags" column whose badges link to `?` + `withTags(params, [...active, tag])`;
    - a tag `<select name="tag">` ("Any tag", then `tag (count)` from `problem.tags`) in the search form, with the active tags kept as hidden inputs;
    - the active tags as chips linking to `withTags` without them;
    - the search placeholder "Search titles and tags".
- [ ] **Step 4:** Web tests, typecheck, lint: PASS.
- [ ] **Step 5:** Commit `feat(web): tag problems and filter the Problems page by tag`.

### Task 5: Problem search in the contest form

**Files:**
- Create: `apps/web/app/lib/contest-problems.ts`, Test: `apps/web/app/lib/contest-problems.test.ts`
- Modify: `apps/web/app/ui/overlays.tsx`, `apps/web/app/ui/classes.ts`, `apps/web/app/styles/app.css` (kit `Combobox`)
- Create: `apps/web/app/components/problem-search.tsx`
- Modify: `apps/web/app/components/contest-form.tsx` (controlled text box, search above it, "slot" wording), `apps/web/app/lib/contest-form.server.ts` (error text says "slot")

**Interfaces:**
- Consumes: `orpc.problem.find` (Task 1/3).
- Produces:
  - `readSlots(text: string): { slot: string; problemIds: number[] }[]`: the order slots first appear; lines split on `\r?\n` and whitespace; a line counts when its second word is a positive integer.
  - `nextSlot(slots: readonly string[]): string | null`: the first unused capital letter `A`–`Z`, case-insensitive; `null` when all are used.
  - `addProblemLine(text: string, slot: string, problemId: number): string`: appends `${slot} ${problemId}` on its own line; no blank line in between; no leading newline when `text` is blank.
  - Kit `Combobox<T>({ label, items, inputValue, onInputValueChange, onPick, itemKey, renderItem, placeholder, empty })`: Base UI `Combobox` with `filter={null}`; the input clears after a pick.
  - `ProblemSearch({ text, onAdd }: { text: string; onAdd: (slot: string, id: number) => void })`

- [ ] **Step 1: Failing tests** in `contest-problems.test.ts`:
  - `readSlots('A 12\r\n\nB 15 readonly\nB 31\nnonsense\nc 9')` equals `[{slot:'A',problemIds:[12]},{slot:'B',problemIds:[15,31]},{slot:'c',problemIds:[9]}]`.
  - `nextSlot(['A','B','c'])` is `'D'`; `nextSlot(['B'])` is `'A'`; `nextSlot([...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'])` is `null`.
  - `addProblemLine('A 12\n', 'B', 31)` is `'A 12\nB 31'`; `addProblemLine('', 'A', 5)` is `'A 5'`; `addProblemLine('A 12', 'A', 7)` is `'A 12\nA 7'`.
- [ ] **Step 2:** Run them: FAIL.
- [ ] **Step 3:** Implement the helpers, the kit `Combobox` (styled with the existing `css.menu`/`css.popLayer`/`css.menuItem` look), and `ProblemSearch`:
  - slot `<select>` (existing slots, then "New slot X" from `nextSlot`); the default is the new slot, or the last slot when none is free;
  - query = input text debounced 250 ms; with no text and a slot that has problems, `like` = that slot's ids;
  - results leave out ids already in `text`, and each shows `#id title`, tag badges and a "hidden" badge when not `AccessLevel.OPEN`;
  - empty text reads "Type a title, tag or number", or "No similar problems" for a slot with problems;
  - on pick, `onAdd(slot, id)`.

  In `ContestForm`, make the textarea controlled (`useState(values.problems)`) and render `ProblemSearch` above it. Change the hint, placeholder and parse error to say `<slot> <problem id> [hidden|readonly]`.
- [ ] **Step 4:** Web tests (incl. consistency), typecheck, lint: PASS.
- [ ] **Step 5:** Commit `feat(web): find problems from the contest editor`.

### Task 6: Live check and push

- [ ] **Step 1:** Run migrations, then build and start Postgres, RabbitMQ, the API and the web app (see earlier sessions' commands).
- [ ] **Step 2:** As admin, tag three problems; check the Problems page filter, chips and column.
- [ ] **Step 3:** In the contest editor, pick a slot that has a tagged problem and check that similar problems appear and that picking one adds its line. Then search by title, tag and number.
- [ ] **Step 4:** As a student (oRPC script), check that `get`/`list` return `tags: []`, and that a `tags` filter, `tags` and `find` are refused. Take a screenshot of the student's Problems page with no tag UI.
- [ ] **Step 5:** `pnpm lint && pnpm typecheck && pnpm test` all PASS; commit the spec and plan if not yet committed; push `claude/problem-tags-for-contests`.
