# Turning results into scores and verdicts

## Intent

What the verdict codes mean, how outputs get compared, and how testcases become a score. A teacher explaining an unexpected verdict to a student, or a setter choosing score rules, needs these semantics.

## Design decisions

**Verdict codes are ordered by severity.** The numbers carry meaning because a submission's verdict is the maximum of its testcases' verdicts. Q (0) and JUDGING (10) sit below everything because neither is a result. AC (20) is the best outcome, then PE (25), WA (30), OLE (35), RE (40), TLE (50), MLE (60), RF (65), CE (70), JE (80), and SE (85) is harshest of all. The values match the legacy PHP judge and the Go daemon reuses the same integers, so the three sides of the system agree without conversion.

**Compile errors never reach the testcases.** When the build fails, or the sandbox cannot start at all, the judge reports the verdict directly with the compiler's message and an empty result list. The API stores that as the submission's verdict and scores nothing, because a program that never ran earned nothing.

**Each testcase awards a fraction of its score.** Every stored result carries `score` from 0 to 1: a full mark for Accepted, a checker's awarded fraction for partial credit, zero otherwise. The submission's score derives from those fractions, which is what lets subtasks and partial credit exist at all.

**Average scoring counts accepted testcases.** Average mode is 100 times the accepted count over the total. Accepted means the verdict AC, so a testcase with a partial-credit checker still counts as fully accepted only when the checker awarded a full mark.

**Subtask scoring caps a subtask at its weakest testcase.** Each subtask carries a name, a point value and a list of testcase name patterns (`*`), and earns `points × min(testcase score)` over the testcases those patterns select. One weak testcase pulls its whole subtask down to what it earned, a subtask whose testcases have no results earns nothing, and testcases outside every subtask earn nothing. Subtasks may overlap: a testcase that fails takes every subtask containing it down with it. This models the classic subtask: a subtask's points arrive together.

**A broken score configuration becomes a Score Error.** An unknown score mode, or subtask mode that lost its subtasks, throws `ScoreError`, and `judgedResult` stores verdict SE with the reason in the message. The service refuses the broken configuration at edit time, but a row that reaches scoring broken becomes one SE submission instead of a crash inside the write consumer.

**Whitespace decides between Presentation Error and Wrong Answer.** When the tokens match but the layout differs, the verdict is PE, which sits between AC and WA in severity. A submission with right content and wrong formatting therefore ranks above one with wrong content. The token test splits both texts on C-locale whitespace and compares the sequences.

**Strict comparison is the default.** With `strictOutput` on, every space and line break must match the expected answer. Setters turn it off per problem when trailing whitespace should not matter, which suits testdata written by hand or carried over from older sets.

**CRLF counts as LF everywhere.** Both comparison modes read Windows line endings as Unix ones before comparing, so a contestant's output written with CRLF fails on content, never on line endings. A lone CR stays as it is.

**Messages never quote the expected answer.** A Wrong Answer message names the position of the mistake: the first differing line, output that ends early, extra output after the last line. The verdict pages are visible to students who have not solved the problem, so a message must not carry the answer inside it.

## API walkthrough

### Reading a verdict

**`Verdict`** in `packages/contract/src/enums.ts` defines the thirteen codes from Q to SE, ordered by severity because the maximum wins. The comment ties the values to the legacy PHP implementation, and the Go judge's `Verdict` constants must match them because the codes travel as plain ints. `VERDICT_LABEL` gives the interface the full names ("Presentation Error"), and `VERDICT_SHORT` gives the badges ("PE").

**`overallVerdict`** takes the numerically largest testcase verdict, with AC as its floor. A run with no results never reaches it, because `judgedResult` turns an empty report into Judge Error first.

### Comparing outputs

**`Comparison`** chooses the whitespace rules. Lenient trims trailing spaces on every line and drops trailing blank lines from both texts before comparing. Exact counts every space and line break. Both read CRLF as LF first.

**`Compare`** decides a run from the expected and the actual text. Identical after the trimming earns Accepted with a full mark. Tokens that match with a different layout earn Presentation Error and a message naming the first differing line in exact mode. Anything else earns Wrong Answer.

**`CompareFiles`** reads the two files and calls `Compare`. An expected output that cannot be read is Judge Error, because a missing answer file is infrastructure trouble rather than the contestant's fault.

**`sameTokens`** is the test that separates PE from WA: both texts split on C-locale whitespace, and the sequences must be equal.

### Awarding a score

**`computeScore`** turns the per-testcase results into the submission's score. Average mode is 100 times accepted over total. Group-min mode adds up the rows `subtaskBreakdown` produces: each subtask earns `points × min(fraction)` over the results its patterns select, ignoring testcases outside every subtask.

**`ScoreError`** carries a broken configuration out of scoring. The write consumer lets it escape to `judgedResult`, which stores the SE verdict and keeps processing the queue.

**`score` on a testcase** carries the awarded fraction, and the checker sets it: a full mark for Accepted, testlib's points convention for partial credit, zero below that. The checkers topic covers how a checker's exit status becomes that fraction.

### Storing the result

**`judgedResult`** assembles the stored outcome. A report carrying its own verdict becomes that verdict with a zero score. Otherwise the results are filtered to the testcases the problem still has, re-sorted by ordinal, summed for time and peaked for memory, and passed to the score computation together with the problem's subtasks already resolved against those same testcases by `resolveSubtasks`, so the breakdown matches subtasks to results by position. The totals follow the sandbox: a testcase's time never exceeds its limit, and the submission's memory is the peak of any single testcase.

**`JudgeTestResultSchema`** bounds what a judge may report: a testcase id, a verdict, non-negative time and memory, a score from 0 to 1, and a message of at most 4096 characters. A malformed report fails contract validation before it reaches any of the scoring code.

## On the submission page

A submission to a problem scored by subtasks opens on a **Subtasks** tab: one row per subtask, with its name, the testcases it selects (as ranges, e.g. `1–3, 7`), its verdict and its points. A testcase may appear in several rows when subtasks overlap. A subtask's verdict is the worst verdict among its testcases, the same rule as the submission's. Its points read `earned / worth`, rounded to two decimals. A subtask still being judged shows "—" until every testcase in it has a result, so the page never shows a total made of half a subtask; a subtask with no results at all reads "No results".

The **Testcases** tab gains a **Subtask** column once the problem is scored by subtasks: each testcase lists every subtask that scores it, comma-separated, or says "Not scored" when no subtask selects it.

The page computes these rows from the problem's subtasks as they are now, not as they were when the submission was judged; storing the resolved subtasks per submission would double the data for a rare case. When the subtasks changed since — re-uploaded testdata, edited subtasks, or a switch between per-testcase and subtask scoring — the rows no longer add up to the stored score, and the page says so above the tabs instead of quietly showing two different totals: "These subtasks changed after this submission was judged; rejudge it to score it by them." Rejudging with the current subtasks makes them agree again.

A problem scored per testcase has no Subtasks tab and no Subtask column: its submission page is the flat testcase table as before.