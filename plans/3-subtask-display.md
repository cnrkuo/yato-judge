# Subtask Display Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** For a problem scored by subtasks, the submission page shows each subtask's testcases, verdict and points, and which subtask each testcase belongs to. It stays live while the submission is judged.

**Architecture:**
- One pure function in `@yato/contract`, `subtaskBreakdown`, turns a problem's score groups and a submission's results into one row per subtask. The API's `GROUP_MIN` scoring becomes the sum of those rows, so the page and the score can't disagree.
- `submission.get` also returns the problem's current score groups. They are `null` unless the problem is scored by subtasks.
- The page computes the rows itself, from the stored results or from the live run's results.

**Tech Stack:** ArkType + oRPC contract, NestJS, React Router, TanStack Query, the UI kit's `DataTable` and `Tabs`, Vitest.

**Spec:** the owner's roadmap item "a better submission page that correctly informs the user about subtask groupings". Decisions:
- This plan uses today's positional groups (`scoreGroups: [points, count][]`, consecutive testcases). Subtasks are shown as "Subtask 1", "Subtask 2"… Named subtasks come with the problem format (plan 5), which only changes the label.
- Groups are read from the problem as it is now, not as it was when the submission was judged. When they no longer add up to the stored score, the page says so and points to a rejudge. Storing groups per submission would double the data for a rare case.

## Global Constraints

- The scoring rule stays exactly as `docs/diving-deeper/scoring.md` describes:
  - a group earns `points × min(testcase score)`;
  - testcases outside every group are ignored;
  - a group with no results earns 0.
- A subtask's verdict is its worst (numerically largest) result verdict, the same rule as `overallVerdict`.
- Scores are shown rounded to 2 decimals, as the page's "Score" stat already is: `Math.round(x * 100) / 100`.
- Runtime shapes live only in `packages/contract`. Rebuild it after changing it.
- Pages write no class names (`app/styles/consistency.test.ts`). Use the existing `DataTable`, `Tabs`, `VerdictBadge` and `Muted`.
- User-visible changes get docs: `docs/diving-deeper/scoring.md`.
- Coverage thresholds in `vitest.config.ts` are never lowered.

## Review Focus

- **The groups changed after the submission was judged,** whether re-uploaded testdata, edited subtasks, or a switch from per-testcase to subtasks. The rows no longer add up to the stored score. The page shows "These subtasks changed after this submission was judged; rejudge it to score it by them." and never silently shows two different totals. (Task 3 test.)
- **A subtask is still being judged.** Its points show "—", not a score from the testcases finished so far. (Task 3 test.)
- **Testcases beyond the last group.** Their Subtask cell reads "Not scored", and no row counts them. (Task 1 and Task 3 tests.)
- **Groups claim more testcases than the problem has.** The extra group shows "No results" and earns 0. (Task 1 test.)
- **The problem switches back to per-testcase scoring.** `scoreGroups` is `null` and the page shows today's flat table. (Task 2 test.)

---

### Task 1: `subtaskBreakdown` in the contract, used by the API's scoring

**Files:**
- Create: `packages/contract/src/subtasks.ts`, exported from `packages/contract/src/index.ts`
- Test: `packages/contract/src/subtasks.test.ts`
- Modify: `apps/api/src/modules/submission/scoring.ts` (`groupMin` uses it)
- Test: `apps/api/src/modules/submission/scoring.test.ts` (existing tests stay unchanged and must pass)

**Interfaces:**
- Produces:

```ts
export interface SubtaskRow {
  /** 1-based, in group order. */
  index: number;
  points: number;
  /** Zero-based ordinal of its first testcase. */
  first: number;
  /** Testcases the group spans. */
  count: number;
  /** Results present for its testcases. */
  done: number;
  /** points × min(score) over the present results; 0 when there are none. */
  earned: number;
  /** Worst verdict among the present results; null when there are none. */
  verdict: number | null;
}
export function subtaskBreakdown(
  groups: readonly (readonly [number, number])[],
  results: readonly { ordinal: number; verdict: number; score: number }[],
): SubtaskRow[];
/** The 1-based subtask a testcase ordinal belongs to, or null when no group covers it. */
export function subtaskOf(groups: readonly (readonly [number, number])[], ordinal: number): number | null;
```

- [ ] **Step 1: Write the failing tests:**
  - `subtaskBreakdown([[30, 2], [70, 3]], results)` with ordinals 0–4, scores `[1, 1, 1, 0.5, 1]` and verdicts AC except ordinal 3 = WA, gives these rows:
    - `{ index: 1, points: 30, first: 0, count: 2, done: 2, earned: 30, verdict: Verdict.AC }`
    - `{ index: 2, points: 70, first: 2, count: 3, done: 3, earned: 35, verdict: Verdict.WA }`
  - `subtaskBreakdown([[50, 2], [50, 2]], resultsFor([0, 1]))` gives `{ done: 0, earned: 0, verdict: null }` for the second row.
  - A result with ordinal 5 under groups `[[100, 2]]` changes no row.
  - `subtaskOf([[30, 2], [70, 3]], 0)` is 1 and `subtaskOf(..., 4)` is 2.
  - `subtaskOf(..., 5)` and `subtaskOf([], 0)` are null.
- [ ] **Step 2:** Run `pnpm --filter @yato/contract test`. Expected: FAIL, because the module doesn't exist.
- [ ] **Step 3:** Implement both functions, export them from `index.ts`, and run `pnpm --filter @yato/contract build`. Then make `groupMin` in `scoring.ts` return the sum of `subtaskBreakdown(groups, results)` rows' `earned`. Keep its `ScoreError` for empty groups.
- [ ] **Step 4:** Run `pnpm --filter @yato/contract test && pnpm --filter @yato/api exec vitest run src/modules/submission`. Expected: PASS, including every existing `scoring.test.ts` case.
- [ ] **Step 5:** Commit `refactor(contract): subtask rows shared by scoring and the submission page`.

### Task 2: `submission.get` returns the problem's subtasks

**Files:**
- Modify: `packages/contract/src/schemas.ts` (`SubmissionSchema`)
- Modify: `apps/api/src/modules/submission/submission.service.ts` (`get`)
- Test: `apps/api/src/modules/submission/submission.service.test.ts`

**Interfaces:**
- Consumes: `found.problem.scoreMode` and `found.problem.scoreGroups`, already loaded in `get`.
- Produces: `SubmissionSchema.scoreGroups: ScoreGroupsSchema.or('null')`. It holds the problem's current groups when `scoreMode === ScoreMode.GROUP_MIN`, and `null` otherwise. `submission.watch` snapshots carry it too, since they reuse `get`.

- [ ] **Step 1: Write the failing tests:**
  - `get` for a submission to a `GROUP_MIN` problem with groups `[[40, 1], [60, 2]]` returns `scoreGroups: [[40, 1], [60, 2]]`;
  - for an `AVERAGE` problem, it returns `scoreGroups: null`.
- [ ] **Step 2:** Run `pnpm --filter @yato/api exec vitest run src/modules/submission/submission.service.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Add the schema field, rebuild the contract, and set the field in `get`.
- [ ] **Step 4:** Rerun the tests, then `pnpm typecheck`. Expected: PASS. Web test fixtures that build a `Submission` may need `scoreGroups: null` added; add it there.
- [ ] **Step 5:** Commit `feat(api): a submission carries its problem's subtasks`.

### Task 3: The submission page shows subtasks

**Files:**
- Modify: `apps/web/app/routes/submission.tsx`
- Test: `apps/web/app/routes/submission-page.test.tsx`
- Modify: `docs/diving-deeper/scoring.md` (a short "On the submission page" section)

**Interfaces:**
- Consumes: `subtaskBreakdown`, `subtaskOf` and `SubtaskRow` (Task 1); `submission.scoreGroups` (Task 2).

- [ ] **Step 1: Write the failing tests** in `submission-page.test.tsx`, seeded like its existing cases:
  - **`scoreGroups: [[30, 2], [70, 3]]` with five results:**
    - the first tab is "Subtasks (2)";
    - its table has rows `1 | 1–2 | Accepted | 30 / 30` and `2 | 3–5 | Wrong Answer | 35 / 70`.
  - **Testcases tab:** it has a "Subtask" column. With groups `[[100, 2]]` and three results, the third row's cell reads "Not scored".
  - **Stale groups:** a judged submission with `score: 100` and groups whose rows add up to 65 shows the stale-groups sentence.
  - **Still judging:** a pending submission whose live run has 1 of 2 testcases in subtask 1 shows "—" in that row's points cell.
  - **`scoreGroups: null`:** there is no "Subtasks" tab and no "Subtask" column, as today.
- [ ] **Step 2:** Run `pnpm --filter @yato/web exec vitest run app/routes/submission-page.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** in `submission.tsx`:
  - `const rows = submission.scoreGroups ? subtaskBreakdown(submission.scoreGroups, results) : null`, using the same `results` the Testcases tab uses (the live run's while pending).
  - **Subtasks tab:** when `rows` is non-null and `results.length > 0`, add a tab `{ id: 'subtasks', label: `Subtasks (${rows.length})` }` right before `testcases`. It holds a `DataTable` with columns:
    - **#** is `index`;
    - **Testcases** is `` `${first + 1}–${first + count}` ``, or just `first + 1` when `count === 1`;
    - **Verdict** is `<VerdictBadge long />`. When `verdict` is null, it's `<Muted>No results</Muted>` once judged, and `<Muted>Waiting</Muted>` while pending;
    - **Points** is `` `${round(earned)} / ${points}` ``. It's `—` while pending and `done < count`.
  - **Testcases tab:** when `scoreGroups` is non-null, `resultColumns` adds a "Subtask" column after "#". Its cell is `subtaskOf(groups, r.ordinal)`, or `<Muted>Not scored</Muted>`.
  - **Stale note:** when not pending and `rows` is non-null, check whether `Math.abs(sum(earned) - submission.score) > 0.005`. If so, show `<Callout>` with the sentence from Review Focus above the tabs.
  - **Docs:** in `scoring.md`, describe the Subtasks tab, the Subtask column, and the stale note with its rejudge remedy.
- [ ] **Step 4:** Run `pnpm lint && pnpm typecheck && pnpm test`. Expected: all pass, including `consistency.test.ts`.
- [ ] **Step 5:** Commit `feat(web): subtasks on the submission page`.
