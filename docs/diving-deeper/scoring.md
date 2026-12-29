# Turning results into scores and verdicts

## Intent

This page explains what the verdict codes mean, how the judge compares outputs, and how testcases become a score. A teacher who explains an unexpected verdict to a student needs these semantics. A setter who selects score rules needs them too.

## Design decisions

**Verdict codes are ordered by severity.** The numbers carry meaning, because a submission's verdict is the maximum of its testcases' verdicts. Q (0) and JUDGING (10) are below everything, because neither is a result. The results, from best to harshest, are:

AC (20), PE (25), WA (30), OLE (35), RE (40), TLE (50), MLE (60), RF (65), CE (70), JE (80) and SE (85).

The values match the legacy PHP judge, and the Go daemon uses the same integers. Thus the three sides of the system agree without conversion.

**Compile errors never reach the testcases.** When the build fails, or the sandbox cannot start at all, the judge reports the verdict directly. The report has the compiler's message and an empty result list. The API stores that as the submission's verdict and scores nothing, because a program that never ran earned nothing.

**Each testcase awards a fraction of its score.** Every stored result carries `score` from 0 to 1. Accepted gives a full mark, a checker can award a fraction as partial credit, and anything else gives zero. The submission's score derives from those fractions. Without them, subtasks and partial credit could not exist.

**Average scoring counts accepted testcases.** Average mode is 100 times the accepted count over the total. Accepted means the verdict AC. Thus a testcase with a partial-credit checker counts only when the checker awarded a full mark.

**Subtask scoring caps a subtask at its weakest testcase.** Each subtask carries a name, a point value and a list of testcase name patterns (`*`). It earns `points × min(testcase score)` over the testcases that those patterns select. One weak testcase reduces its whole subtask to what that testcase earned. A subtask whose testcases have no results earns nothing, and testcases outside every subtask earn nothing.

Subtasks may overlap. If a testcase fails, every subtask that contains it fails too. This models the classic subtask, whose points arrive together.

**A broken score configuration becomes a Score Error.** An unknown score mode throws `ScoreError`, and so does subtask mode that lost its subtasks. `judgedResult` then stores the verdict SE with the reason in the message. The service refuses the broken configuration at edit time. If a broken row still reaches scoring, it becomes one SE submission, not a crash inside the write consumer.

**Whitespace decides between Presentation Error and Wrong Answer.** When the tokens match but the layout differs, the verdict is PE, which is between AC and WA in severity. Thus a submission with right content and wrong formatting ranks above one with wrong content. The token test splits both texts on C-locale whitespace and compares the sequences.

**Strict comparison is the default.** With `strictOutput` on, every space and line break must match the expected answer. Setters disable it per problem when trailing whitespace should not matter. This suits testdata that someone wrote by hand or copied from older sets.

**CRLF counts as LF everywhere.** Both comparison modes read Windows line endings as Unix ones before they compare. Thus a participant's output with CRLF can fail on content, but never on line endings. A lone CR stays as it is.

**Messages never quote the expected answer.** A Wrong Answer message names only the position of the mistake. This is the first differing line, output that ends early, or extra output after the last line. Students who did not solve the problem can see the verdict pages, so a message must not carry the answer.

## API walkthrough

### Reading a verdict

**`Verdict`** in `packages/contract/src/enums.ts` defines the thirteen codes from Q to SE. They are ordered by severity, because the maximum wins. The comment there ties the values to the legacy PHP implementation. The Go judge's `Verdict` constants must match them, because the codes travel as plain ints. `VERDICT_LABEL` gives the interface the full names ("Presentation Error"), and `VERDICT_SHORT` gives the badges ("PE").

**`overallVerdict`** takes the numerically largest testcase verdict, with AC as its floor. A run with no results never reaches it, because `judgedResult` first turns an empty report into Judge Error.

### Comparing outputs

**`Comparison`** selects the whitespace rules. Lenient trims trailing spaces on every line and drops trailing blank lines from both texts before it compares them. Exact counts every space and line break. Both read CRLF as LF first.

**`Compare`** decides a run from the expected and the actual text:

- Texts that are identical after the trimming earn Accepted with a full mark.
- Tokens that match with a different layout earn Presentation Error. In exact mode, the message names the first differing line.
- Anything else earns Wrong Answer.

**`CompareFiles`** reads the two files and calls `Compare`. If it cannot read the expected output, the result is Judge Error. A missing answer file is infrastructure trouble, not the participant's fault.

**`sameTokens`** is the test that separates PE from WA. It splits both texts on C-locale whitespace, and the sequences must be equal.

### Awarding a score

**`computeScore`** turns the per-testcase results into the submission's score. Average mode is 100 times accepted over total. Group-min mode adds the rows that `subtaskBreakdown` produces. Each subtask earns `points × min(fraction)` over the results that its patterns select. Testcases outside every subtask are ignored.

**`ScoreError`** carries a broken configuration out of scoring. `judgedResult` catches it and stores the SE verdict, and the write consumer continues with the queue.

**`score` on a testcase** carries the awarded fraction, and the checker sets it. Accepted is a full mark, testlib's points convention gives partial credit, and anything below that is zero. The checkers topic covers how a checker's exit status becomes that fraction.

### Storing the result

**`judgedResult`** assembles the stored outcome. If a report carries its own verdict, the function stores that verdict with a zero score. Otherwise, it does these steps:

1. It keeps only the results for testcases that the problem still has.
2. It sorts them by ordinal again.
3. It sums their times and takes the peak of their memory.
4. It passes them to the score computation, together with the problem's subtasks.

`resolveSubtasks` already resolved those subtasks against the same testcases, so the breakdown matches subtasks to results by position. The totals follow the sandbox. A testcase's time never exceeds its limit, and the submission's memory is the peak of any single testcase.

**`JudgeTestResultSchema`** bounds what a judge may report:

- a testcase id
- a verdict
- non-negative time and memory
- a score from 0 to 1
- a message of at most 4096 characters

A malformed report fails contract validation before it reaches any of the scoring code.

## On the submission page

If a problem is scored by subtasks, its submission page opens on a **Subtasks** tab. The tab has one row per subtask, with its name, the testcases that it selects, its verdict and its points. The testcases appear as ranges, such as `1–3, 7`. A testcase may appear in several rows when subtasks overlap. A subtask's verdict is the worst verdict among its testcases, the same rule as the submission's. Its points read `earned / worth`, rounded to two decimals.

During judging, a subtask shows "—" until every testcase in it has a result. Thus the page never shows a total made of half a subtask. A subtask with no results at all reads "No results".

The **Testcases** tab has a **Subtask** column when the problem is scored by subtasks. Each testcase lists every subtask that scores it, comma-separated. It says "Not scored" when no subtask selects it.

The page computes these rows from the problem's subtasks as they are now, not as they were at judging time. A copy of the resolved subtasks in each submission would double the data for a rare case.

The subtasks can change after judging, when someone uploads new testdata, edits the subtasks, or switches between per-testcase and subtask scoring. The rows then no longer add up to the stored score, and the page says so above the tabs. It does not quietly show two different totals. The message is:

"These subtasks changed after this submission was judged; rejudge it to score it by them."

A rejudge with the current subtasks makes them agree again.

A problem scored per testcase has no Subtasks tab and no Subtask column. Its submission page is the flat testcase table.
