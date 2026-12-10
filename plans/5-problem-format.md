# Problem Package Format Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:**
- A problem can be described completely by a zip "package" and moved in and out of YATO with it: its settings, statement, checker, attachments and testcases.
- Subtasks are stored by name, with testcase membership given by name, so they can overlap and survive re-uploads.

**Architecture:**
- **The format.** `problem.yaml`, at the package root, is described by an ArkType schema in `@yato/contract`, so the API and the bulk importer (plan 6) check it the same way.
- **Subtasks.** Today's positional `score_groups` column becomes a `subtasks` column holding `{ name, points, testcases: pattern[] }`. A migration converts existing problems.
  - `resolveSubtasks` in the contract turns the patterns into testcase ordinals.
  - Scoring and the submission page (plan 3) use the resolved form.
- **Packages in the API.** A pure module reads and writes the zip. `problem.exportPackage` and `problem.importPackage` sit on top of it.
  - An import is fully validated before anything is written.
  - Importing into an existing problem replaces its content.

**Tech Stack:** ArkType, `yaml` 2.9.1, `fflate` (already used for testdata), Drizzle/Postgres, NestJS, oRPC, React Router, Vitest, Playwright.

**Spec:** the owner's roadmap items "a structured way to describe and store problems", which bulk import needs, and "a better submission page that correctly informs the user about subtask groupings", which it leads to. Decisions:
- **The package is a zip.** `problem.yaml` sits at its root. Besides it, the zip may hold `statement.md`, `checker.cpp`, `attachments/<name>`, and `tests/<name>.in` with `tests/<name>.ans` (or `.out`).
- **Subtasks are stored by name, and select testcases by pattern.** A pattern is a testcase name in which `*` matches any run of characters. There is no other glob syntax and no escaping.
  - A testcase may belong to several subtasks.
  - The scoring rule is unchanged: a subtask earns `points × min(score)` over its testcases, and testcases in no subtask earn nothing.
- **An import into an existing problem replaces everything:** settings, statement, checker, the whole set of testcases and the whole set of attachments. This differs from the editor's testdata upload, which merges. Re-importing the same package is then idempotent.
- **The package format has a version:** `format: yato/1`. Other values are refused by name.
- **This plan comes after plans 1 and 3.** It uses plan 1's `statementPdf` column and replaces plan 3's positional `subtaskBreakdown` input.

The `problem.yaml` of format `yato/1`. Every key except `format` and `title` is optional, with the default shown:

```yaml
format: yato/1
title: A + B                # 1–200 characters
tags: []                    # the editor's tag rules
time_limit_ms: 1000         # 100–60000
memory_limit_mb: 256        # 4–4096
strict_output: true         # ignored when checker.cpp is present
statement_pdf: null         # a file name in attachments/ ending in .pdf (plan 1)
visibility:
  statement: hidden         # open | admin | hidden
  source_code: hidden       # open | hidden
submit_open: false
scoring: per-testcase       # per-testcase | subtasks
subtasks: []                # required and non-empty when scoring is subtasks
#  - name: Small inputs     # 1–60 characters, unique within the problem
#    points: 30             # >= 0
#    testcases: ["small-*", "sample"]
```

## Global Constraints

- The package's limits match a testdata upload: the zip may be at most `config.maxUploadBytes`, and at most four times that once extracted.
- Names follow the existing rules:
  - attachment names match `AttachmentNameSchema`;
  - testcase names are cut to 64 characters, as `readTestdataArchive` does;
  - `checker.cpp` is at most `CODE_MAX_LENGTH` characters.
- Every import error is a `BadRequestError` naming the file and key, for example `problem.yaml: subtasks[1].points must be at least 0`, or `subtask "Small inputs" matches no testcase`. An import that fails validation writes nothing.
- Runtime shapes live only in `packages/contract`. Rebuild it after changing it.
- Pages write no class names. User-visible changes get docs:
  - `docs/reference/problem-package.md` (new);
  - `docs/diving-deeper/authoring-problems.md`;
  - `docs/diving-deeper/scoring.md`;
  - `docs/reference/contract.md`.
- Coverage thresholds in `vitest.config.ts` are never lowered.

## Review Focus

- **The import form is posted from a page the upload limit doesn't cover.** `apps/web/app/lib/body-limit.server.ts` only lets `/problems/:id/edit` carry large bodies. The new import page's path must be added, or every real package gets a 413. (Task 4 test.)
- **A package whose `tests/` is empty, or whose `.in` files have no answers.** A per-testcase package is refused: "The package has no testcases (tests/<name>.in with tests/<name>.ans)". (Task 3 test.)
- **The existing problems' subtasks after the migration.**
  - Each converted problem's subtasks are named "Subtask 1", "Subtask 2"… and list exactly the testcase names its positional group covered.
  - A group that covered no testcase keeps an empty list and earns 0, as before.
  
  (Task 2 test, run against the migration SQL.)
- **A subtask pattern in the editor matches nothing,** because testdata hasn't been uploaded yet. The editor saves it and shows "matches no testcase" next to the field. Only a package import refuses it. (Task 2 test.)
- **The import fails after a new problem was created,** say on a storage error mid-write. The message names the problem and says to import into it again. Since an import into an existing problem replaces everything, that repairs it. (Task 4 test.)

---

### Task 1: The format in the contract

**Files:**
- Create: `packages/contract/src/problem-package.ts`, exported from `index.ts`. Test: `packages/contract/src/problem-package.test.ts`

**Interfaces:**
- Produces:

```ts
export const PACKAGE_FORMAT = 'yato/1';
export const SubtaskSchema = type({ name: trimmed(1, 60), points: 'number >= 0', testcases: 'string[]' });
export const SubtasksSchema: Type<{ name: string; points: number; testcases: string[] }[]>; // names unique
/** problem.yaml after defaults; keys exactly as in the plan's example. */
export const ProblemManifestSchema: Type<ProblemManifest>;
export interface ResolvedSubtask { name: string; points: number; ordinals: number[] }
/** `*` matches any run of characters; everything else literally. */
export function matchesTestcase(pattern: string, name: string): boolean;
/** Each subtask's matching testcase ordinals, ascending, without duplicates. */
export function resolveSubtasks(
  subtasks: readonly { name: string; points: number; testcases: readonly string[] }[],
  testcases: readonly { name: string; ordinal: number }[],
): ResolvedSubtask[];
```

- [ ] **Step 1: Write the failing tests:**
  - **Defaults:** `ProblemManifestSchema({ format: 'yato/1', title: 'A' })` fills every default above. `visibility.statement` stays the word `'hidden'`; the API maps it to `AccessLevel`.
  - **Refused:**
    - `format: 'yato/2'`;
    - `scoring: 'subtasks'` with `subtasks: []`;
    - two subtasks named `'A'`;
    - `time_limit_ms: 50`;
    - `statement_pdf: 'x.png'`.
  - **`matchesTestcase`:**
    - `('small-*', 'small-03')` is true;
    - `('small-*', 'big-01')` is false;
    - `('*', '')` is true;
    - `('a.b', 'axb')` is false, since `.` is literal;
    - `('1', '10')` is false.
  - **`resolveSubtasks`:** `[{ name: 'S', points: 30, testcases: ['s*', 'sample'] }]` against testcases `sample#0, s1#1, big#2` gives `[{ name: 'S', points: 30, ordinals: [0, 1] }]`.
- [ ] **Step 2:** Run `pnpm --filter @yato/contract test`. Expected: FAIL.
- [ ] **Step 3:** Implement. Turn a pattern into a `RegExp` by escaping every character except `*`, which becomes `.*`, and anchoring it with `^…$`. Rebuild the contract.
- [ ] **Step 4:** Rerun the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(contract): the yato/1 problem package format`.

### Task 2: Subtasks stored by name

**Files:**
- Modify: `apps/api/src/database/schema.ts`. Replace `scoreGroups` with `subtasks: jsonb().$type<{ name: string; points: number; testcases: string[] }[]>().notNull().default([])`.
- Create: `apps/api/migrations/0013_named_subtasks.sql` (the next free number). Generate it with `pnpm --filter @yato/api exec drizzle-kit generate --name named_subtasks`, then place the conversion below between the generated `ADD COLUMN` and `DROP COLUMN`.
- Modify:
  - `packages/contract/src/schemas.ts`: `ProblemSchema.subtasks: SubtasksSchema` and `ProblemUpdateInputSchema['subtasks?']`; remove `scoreGroups` and `ScoreGroupsSchema`;
  - `apps/api/src/modules/problem/problem.service.ts`;
  - `apps/api/src/modules/submission/judging.ts` (`ScoringRules`) and `scoring.ts`;
  - `apps/api/src/modules/submission/result.service.ts`;
  - `apps/web/app/lib/problem-form.ts`, replacing `parseScoreGroups`/`formatScoreGroups` with `parseSubtasks`/`formatSubtasks`;
  - `apps/web/app/routes/problem-edit.tsx`.
- Modify (plan 3's pieces):
  - `packages/contract/src/subtasks.ts`: `subtaskBreakdown` takes `ResolvedSubtask[]` and `SubtaskRow` gains `name` and `ordinals`, losing `first` and `count`;
  - `SubmissionSchema`: `scoreGroups` becomes `subtasks: ResolvedSubtaskSchema.array().or('null')`;
  - `apps/web/app/routes/submission.tsx`.
- Test: the files beside each, plus `apps/api/src/database/migrations.test.ts` (create it if missing) for the conversion.

The conversion:

```sql
UPDATE "problems" p SET "subtasks" = coalesce((
  SELECT jsonb_agg(jsonb_build_object(
    'name', 'Subtask ' || g.n,
    'points', (g.grp->>0)::numeric,
    'testcases', coalesce((
      SELECT jsonb_agg(t."name" ORDER BY t."ordinal") FROM "testcases" t
      WHERE t."problem_id" = p."id" AND t."ordinal" >= g.start AND t."ordinal" < g.start + (g.grp->>1)::int
    ), '[]'::jsonb)) ORDER BY g.n)
  FROM (
    SELECT e.grp, e.n, coalesce(sum((e.grp->>1)::int) OVER (ORDER BY e.n ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS start
    FROM jsonb_array_elements(p."score_groups") WITH ORDINALITY AS e(grp, n)
  ) g
), '[]'::jsonb);
```

**Interfaces:**
- Consumes: Task 1's `SubtasksSchema`, `resolveSubtasks` and `ResolvedSubtask`.
- Produces:
  - `ScoringRules = { scoreMode: string; subtasks: ResolvedSubtask[] }`, resolved by `result.service.ts` from the problem's testcases;
  - `parseSubtasks(text: string): { name: string; points: number; testcases: string[] }[] | null`. One line per subtask: `<name> | <points> | <pattern> <pattern> …`;
  - `formatSubtasks(subtasks): string`, its inverse.

- [ ] **Step 1: Write the failing tests.**
  - **The migration test** follows the repository tests' database setup; see `problem.repository.test.ts` for how they connect.
    - It applies migrations up to 0012 and inserts a problem with `score_groups = [[30,2],[70,2]]` and testcases `a#0`, `b#1`, `c#2`. Then it applies 0013.
    - Expect `subtasks` to equal `[{name:'Subtask 1',points:30,testcases:['a','b']},{name:'Subtask 2',points:70,testcases:['c']}]`.
  - **`parseSubtasks`:**
    - `'Small | 30 | s* sample\nAll | 70 | *'` gives two subtasks;
    - `'Small | x | s*'` gives null.
  - **Round trip:** `formatSubtasks(parseSubtasks(t)!)` equals `t` for that text.
  - **Scoring:** `computeScore(GROUP_MIN, [{name:'A',points:50,ordinals:[0,1]},{name:'B',points:50,ordinals:[1,2]}], results)`, with ordinal 1 at score 0, is 0. The testcase is shared, so both subtasks lose.
  - **`subtaskBreakdown`:**
    - each row carries `name`;
    - a subtask with `ordinals: []` gives `earned: 0, verdict: null`.
  - **The editor:**
    - a pattern matching no testcase still saves;
    - the page shows `matches no testcase` under the field for it.
- [ ] **Step 2:** Run `pnpm test`. Expected: FAIL, in the new cases and in every file still using `scoreGroups` (typecheck).
- [ ] **Step 3: Implement.**
  - Follow `pnpm typecheck` errors until no `scoreGroups` remains (`grep -rn scoreGroups apps packages --include=*.ts --include=*.tsx` prints nothing outside `dist/`).
  - **On the submission page,** the Testcases column shows the subtask's ordinals as ranges, e.g. `1–3, 7`. The Subtask column lists every subtask a testcase is in, by name, comma-separated.
  - **Docs:** the subtask sections of `authoring-problems.md` and `scoring.md`, and `contract.md`.
- [ ] **Step 4:** Run `pnpm lint && pnpm typecheck && pnpm test`. Expected: all pass.
- [ ] **Step 5:** Commit `feat: subtasks stored by name, with testcase patterns`.

### Task 3: Reading and writing packages

**Files:**
- Modify: `apps/api/src/modules/problem/testdata-archive.ts`. Extract `pairTestcases(entries: Record<string, Uint8Array>): TestcaseFiles[]` from `readTestdataArchive`, which keeps its behavior and calls it.
- Create: `apps/api/src/modules/problem/problem-package.ts`. Test: `problem-package.test.ts`
- Modify: `apps/api/package.json`, adding `"yaml": "2.9.1"`.

**Interfaces:**
- Consumes: Task 1's `ProblemManifestSchema` and `resolveSubtasks`; `pairTestcases`; `fflate`'s `unzipSync` and `zipSync`.
- Produces:

```ts
export interface ProblemPackage {
  manifest: ProblemManifest;
  statement: string;          // statement.md, or ''
  checker: string;            // checker.cpp, or ''
  attachments: { name: string; data: Uint8Array }[];
  testcases: TestcaseFiles[]; // tests/, paired and ordered as readTestdataArchive does
}
/** Throws BadRequestError naming the file and key; never returns a package that would fail to import. */
export function readProblemPackage(zip: Uint8Array, maxExtractedBytes: number): ProblemPackage;
/** problem.yaml (with every key written out), then the files; deterministic order, so equal packages give equal bytes. */
export function writeProblemPackage(pkg: ProblemPackage): Uint8Array;
```

- [ ] **Step 1: Write the failing tests:**
  - **Round trip:** `readProblemPackage(writeProblemPackage(pkg), 1e8)` deep-equals `pkg`, for a package with two subtasks, one attachment, a checker and three testcases.
  - **A package nested in a folder** (`a-plus-b/problem.yaml`, `a-plus-b/tests/…`) is read the same as at the root, as long as there is exactly one folder at the top level.
  - **Refusals, each with its exact message:**
    - no `problem.yaml`: "The package has no problem.yaml at its root";
    - YAML that doesn't parse: `problem.yaml: <yaml's message>`;
    - a schema failure: `problem.yaml: <ArkType summary>`;
    - no testcases: the sentence in Review Focus;
    - a subtask matching nothing: `subtask "<name>" matches no testcase`;
    - a `statement_pdf` missing from `attachments/`: `statement_pdf names attachments/<x>, which the package doesn't have`;
    - a bad attachment name: `attachments/<x>: file names may only contain letters, digits, ".", "_" and "-" (max 64 characters)`;
    - a zip bomb over budget: "The package is too large when extracted".
  - **`writeProblemPackage` is deterministic:** the same package gives the same bytes. Use `mtime: new Date(0)` for every entry.
- [ ] **Step 2:** Run `pnpm --filter @yato/api exec vitest run src/modules/problem/problem-package.test.ts src/modules/problem/testdata-archive.test.ts`. Expected: FAIL in the new file. The existing archive tests still pass.
- [ ] **Step 3:** Implement. Files outside the known names are ignored, the way the testdata reader ignores unpaired files.
- [ ] **Step 4:** Rerun the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(api): read and write problem packages`.

### Task 4: Import and export, in the API and on the site

**Files:**
- Modify: `packages/contract/src/contract.ts`, adding to `problem`:
  - `exportPackage: base.input(byProblem).output(s.FileSchema)`;
  - `importPackage: base.input(type({ file: s.FileSchema, 'problemId?': s.IdSchema })).output(type({ id: s.IdSchema }))`.
- Create: `apps/api/src/modules/problem/package.service.ts`. Test: `package.service.test.ts`. Wire it into `problem.module.ts` and `problem.controller.ts`, following the attachment procedures.
- Create:
  - `apps/web/app/routes/problem-package.ts`: GET `/problems/:id/package.zip`, streaming the file as `application/zip` with `Content-Disposition: attachment; filename="problem-<id>.zip"`;
  - `apps/web/app/routes/problem-import.tsx`: `/problems/import`, admin only. It has a form with `<input type="file" aria-label="Problem package" accept=".zip">` and a button "Import". On success, it redirects to `/problems/<id>/edit`.
- Modify:
  - `apps/web/app/routes.ts`;
  - `apps/web/app/lib/body-limit.server.ts`: `UPLOAD_PATH` becomes `/^\/problems\/(\d+\/edit|import)(\.data)?$/`;
  - `apps/web/app/routes/problems.tsx`: an "Import a package" button for admins;
  - `apps/web/app/routes/problem-edit.tsx`: a "Package" card with a "Download as a package" link, and a "Replace from a package" form (intent `REPLACE_PACKAGE`, file input `aria-label="Replacement package"`) whose notice says what it replaces.
- Modify: `apps/web/scripts/e2e.mjs`; `docs/reference/problem-package.md` (new); `docs/diving-deeper/authoring-problems.md`.

**Interfaces:**
- Consumes: Task 3's `readProblemPackage` and `writeProblemPackage`; `ProblemService.create`, `ProblemService.update` and `ProblemService.editable`; `TestdataService` and `AttachmentService` storage paths; `config.maxUploadBytes`.
- Produces:
  - `PackageService.export(actor, problemId): Promise<File>`, for editors only;
  - `PackageService.import(actor, file, problemId?): Promise<{ id: number }>`. Without `problemId`, admins only; it creates a new problem owned by the actor.

- [ ] **Step 1: Write the failing tests:**
  - **Round trip in `package.service.test.ts`** (fake repositories and storage, as `attachment.service.test.ts` uses): export → import as new → export again gives equal bytes.
  - **Importing into a problem with attachments `old.txt` and `keep.png`** whose package has `keep.png` and `new.txt`:
    - `old.txt` is deleted from storage and the repository;
    - `keep.png` is replaced;
    - `new.txt` is added;
    - testcases are replaced, not merged.
  - **A non-admin import without `problemId`** is a `ForbiddenError`.
  - **A storage failure after creating a new problem** rejects with `Problem <id> was created, but the import stopped: <reason>. Import the package into it again to finish.`
  - **In `body-limit.server.test.ts`,** an upload-sized POST to `/problems/import.data` from an admin passes, and from a guest gets 413.
  - **e2e:**
    - download `/problems/<id>/package.zip` for the e2e problem;
    - import it on `/problems/import`;
    - check that the new problem's edit page shows the same title and testcase count, and that it judges an accepted solution as Accepted.
- [ ] **Step 2:** Run the unit tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Import validates with `readProblemPackage` before any write.
  - Then it writes, in this order:
    1. settings and statement through `ProblemService.update`;
    2. checker;
    3. attachments;
    4. testcases, cleared then set;
    5. last, `statementPdf`, so plan 1's check finds the attachment.
  - Map visibility words to `AccessLevel`: `open` → `OPEN`, `admin` → `ADMIN`, `hidden` → `HIDDEN`. Map `scoring`: `per-testcase` → `ScoreMode.AVERAGE`, `subtasks` → `ScoreMode.GROUP_MIN`.
  - **The reference page** documents every key, the file layout and the defaults, taking the example from this plan's Spec. It gives the error messages, and says that an import replaces everything while the editor's testdata upload merges.
- [ ] **Step 4:** Run `pnpm lint && pnpm typecheck && pnpm test`, then the stack and `pnpm test:e2e`. Expected: all pass.
- [ ] **Step 5:** Commit `feat: import and export problem packages`.
