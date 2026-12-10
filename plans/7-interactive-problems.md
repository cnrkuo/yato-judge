# Interactive Problems Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A problem can be interactive. The submission talks, through its standard streams, to the problem's interactor (a testlib-style C++ program), and the interactor decides the verdict for each testcase.

**Architecture:**
- **The problem.** A boolean `interactive` column. When it's set, the problem's existing `checker` source is its interactor.
- **The API.** It sends `interactive` in the judge task. It hands interactive submissions only to judges whose fetch announces the `interactive` feature, so an older judge in a mixed fleet never gets them.
- **The Go sandbox** accepts open pipe ends for a jail's standard streams.
- **The runner** connects two jails, the program and the interactor, with two pipes, runs them at the same time, and combines both results into one verdict by a fixed rule (a pure function).

**Tech Stack:** Go (`judge/internal/{sandbox,runner,worker,judge,api}`), nsjail, testlib.h (already shipped for checkers, `config.TestlibPath`), NestJS, Drizzle, ArkType + oRPC, React Router, Vitest, Playwright.

**Spec:** the owner's roadmap item "interactive questions". Decisions:
- **testlib conventions.** The interactor runs as `./interactor input /tmp/tout answer`:
  - `input` is the testcase's `.in` file and `answer` its `.ans`, which may be empty;
  - its stdin is the program's stdout, and its stdout is the program's stdin;
  - `/tmp/tout` is testlib's output file. It's discarded, since no separate checker runs afterwards.
- **The interactor's exit status and stderr are read by the existing `checker.Interpret`** (ok, wrong answer, points, FAIL…).
- **The combined verdict, first match wins:**
  1. **Judge Error** if the interactor failed: `FAIL` (exit 3), any other exit status `Interpret` calls a Judge Error, a signal, or its own time or memory limit.
  2. **The program's own verdict** if it ran out of time or memory, wrote too much output, or made a forbidden call (TLE, MLE, OLE, RF). A program that never flushes, and so waits forever, is TLE.
  3. **RE** if the program crashed and the interactor either accepted or reported `unexpected eof` (exit 8). The crash came first.
  4. **Otherwise, the interactor's outcome** (Accepted, Wrong Answer, Presentation Error, partial). A program killed by `SIGPIPE`, or one that failed writing because the interactor had already quit, gets the interactor's verdict.
- **Limits:**
  - the program keeps the problem's time and memory limits and today's wall limit (`2 × time + 1000 ms`);
  - the interactor gets `config.CheckerTimeMs` of CPU and `config.CheckerMemoryKb`, with a wall limit of the program's wall limit plus 1000 ms, so in a deadlock the program's limit always ends first.
- **Interactive problems never compare outputs.** `strict_output` doesn't apply to them, and `.ans` files may be empty.
- **Plan 5's package format** gains `interactor.cpp`. A package holding both `interactor.cpp` and `checker.cpp` is refused.

## Global Constraints

- **The interactor gets the checker's jail,** its own read-only box like `runChecker`'s, with `Syscalls: sandbox.Build`. The program keeps the submission's jail. Neither sees the other's files. Only the two pipes connect them.
- **`Sandbox.Run` takes ownership of the pipe ends it's given** and closes its copies right after the jail starts. Otherwise a jail never sees end-of-file when its peer exits.
- **Feature name:** the string `interactive`, sent in the judge fetch body as `features: ["interactive"]`.
- **Go:** gofmt, `go vet` and staticcheck clean (`pnpm lint:judge`). Jail tests follow `judge/internal/jailtest` and skip where user namespaces are restricted, as the existing ones do.
- **Docs:**
  - a new `docs/diving-deeper/interactive-problems.md`, listed in `docs/overall-structure.md`'s Diving Deeper table;
  - `docs/diving-deeper/checkers.md`;
  - `docs/diving-deeper/judge-machines.md`, on the feature and mixed fleets;
  - `docs/reference/contract.md`;
  - `docs/reference/problem-package.md`.
- Coverage thresholds in `vitest.config.ts` are never lowered. The Go coverage script (`judge/scripts/coverage.sh`) must still pass.

## Review Focus

- **An older judge in the fleet.** It ignores the unknown `interactive` field and would run the interactor as a checker. The API must never hand it an interactive submission: it puts the submission back in the queue, as it does for a language the judge lacks. (Task 2 test.)
- **A program that forgets to flush.** Both sides wait. The program's wall limit ends it, and the verdict is TLE, not Judge Error or Wrong Answer. (Task 4 jail test.)
- **The interactor rejects an answer and quits while the program is still writing.** The program dies of `SIGPIPE`, or exits 1 with Python's `BrokenPipeError`. The verdict is Wrong Answer, not RE. (Task 4 table test.)
- **A program that crashes at once.** The interactor reads end-of-file and reports `unexpected eof`. The verdict is RE. (Task 4 table test.)
- **An interactive problem saved without an interactor.** It's refused: "An interactive problem needs its interactor's source". (Task 1 test.)

---

### Task 1: Interactive problems in the contract, API and editor

**Files:**
- Modify: `apps/api/src/database/schema.ts`, adding `interactive: boolean().notNull().default(false)` to `problems`
- Create: the next migration, via `pnpm --filter @yato/api exec drizzle-kit generate --name interactive_problems`
- Modify:
  - `packages/contract/src/schemas.ts`: `ProblemSchema.interactive: 'boolean'` and `ProblemUpdateInputSchema['interactive?']`;
  - `packages/contract/src/problem-package.ts`: the manifest gains no key, since `interactor.cpp`'s presence decides;
  - `apps/api/src/modules/problem/problem.service.ts`;
  - `apps/api/src/modules/problem/problem-package.ts`: read and write `interactor.cpp`;
  - `apps/web/app/routes/problem-edit.tsx`: an "Interactive" switch next to the checker field. When it's on, the field's label reads "Interactor (C++ with testlib.h)" and its hint links the new docs page;
  - `apps/web/app/lib/details.ts`: the "Checker" fact reads `Interactive` for interactive problems.
- Test: `problem.service.test.ts`, `problem-package.test.ts`, `problem-edit-page.test.tsx`, `apps/web/app/lib/details.test.ts`

**Interfaces:**
- Produces:
  - `problem.interactive: boolean` everywhere a problem is read;
  - `update` rejects `{ interactive: true }` when the resulting checker source is empty, with `BadRequestError('An interactive problem needs its interactor\'s source')`.

- [ ] **Step 1: Write the failing tests:**
  - **The service:**
    - `update(admin, 7, { interactive: true })` on a problem with an empty checker rejects with that message;
    - `{ interactive: true, checker: '<source>' }` is saved;
    - `get` returns `interactive`.
  - **Packages:**
    - a package with `interactor.cpp` reads as `interactive: true`, with the source as `checker`;
    - one with both files is refused with "A package has either checker.cpp or interactor.cpp, not both";
    - writing an interactive problem emits `interactor.cpp`, not `checker.cpp`.
  - **Details:** `problemDetails({ ..., interactive: true })` has `['Checker', 'Interactive']`.
  - **The editor:** with the switch on, the label reads "Interactor (C++ with testlib.h)".
- [ ] **Step 2:** Run `pnpm test`. Expected: FAIL in those cases.
- [ ] **Step 3:** Implement, rebuild the contract, and add `interactive` to `ProblemPackage`.
- [ ] **Step 4:** Run `pnpm lint && pnpm typecheck && pnpm test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: interactive problems in the contract, API and editor`.

### Task 2: The judge protocol

**Files:**
- Modify:
  - `packages/contract/src/contract.ts`: the `judge.fetch` input gains `'features?': type("'interactive'").array().atMostLength(8)`; the task schema gains `interactive: 'boolean'`;
  - `apps/api/src/modules/judge/judge.service.ts` (`fetch`, `claimNext`, `taskOf`) and `judge.controller.ts`.
- Test: `apps/api/src/modules/judge/judge.service.test.ts`

**Interfaces:**
- Consumes: `problem.interactive` (Task 1).
- Produces:
  - judge tasks carry `interactive`;
  - `claimNext(judge, languages, features)` treats a claimed interactive submission like one in a language the judge lacks, when `features` lacks `'interactive'`. It releases the submission (`submissions.release`), pushes it back with its language, and records it in `deferred`.

- [ ] **Step 1: Write the failing tests:**
  - **A judge fetching without features** while only an interactive submission is queued gets no task. The submission is waiting again (`verdict === Verdict.Q`) and is back in the queue.
  - **A judge fetching with `features: ['interactive']`** gets it, with `interactive: true`.
  - **A non-interactive submission** goes to either judge, as today.
- [ ] **Step 2:** Run `pnpm --filter @yato/api exec vitest run src/modules/judge`. Expected: FAIL.
- [ ] **Step 3:** Implement. The check happens after `submissions.claim` succeeds, reading the problem's `interactive` with the repository call `taskOf` already makes.
- [ ] **Step 4:** Rerun the tests, then `pnpm typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(api): interactive submissions go only to judges that can run them`.

### Task 3: Pipes as a jail's standard streams

**Files:**
- Modify: `judge/internal/sandbox/sandbox.go` (`RunSpec`, `openStreams` and `Run`)
- Test: `judge/internal/sandbox/sandbox_test.go` (unit) and `jail_test.go` (jail)

**Interfaces:**
- Produces:
  - `RunSpec.StdinFile, StdoutFile *os.File`. When non-nil, they're used instead of `Stdin`/`Stdout`.
  - `Run` closes them once `command.Start` has returned, whether or not it succeeded.

- [ ] **Step 1: Write the failing tests:**
  - **Unit:** `openStreams` with `StdinFile` set returns that file as `files[0]` and doesn't open `Stdin`.
  - **Jail** (skipped like the others when jails can't run):
    - two `Run`s in goroutines, `cat` and `head -c 5`, connected by an `os.Pipe` with `/box/in` holding `hello world`;
    - the second's stdout holds `hello`;
    - both end within 5 s, which proves the parent's copies were closed;
    - each `StdinFile`/`StdoutFile` given is closed afterwards: a `Close` returns `os.ErrClosed`.
- [ ] **Step 2:** Run `go test -C judge ./internal/sandbox/...`. Expected: FAIL to compile, since the fields don't exist yet.
- [ ] **Step 3:** Implement. Close the given files after `command.Start()` and before waiting, alongside the existing `statusWrite.Close()`.
- [ ] **Step 4:** Rerun the tests, then `pnpm lint:judge`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(judge): pipes as a jail's standard streams`.

### Task 4: Running an interaction

**Files:**
- Create: `judge/internal/runner/interaction.go`. Test: `interaction_test.go` (table) and cases in `runner_test.go` (jail)
- Modify:
  - `judge/internal/judge/judge.go`: `Task.Interactive bool` with the JSON tag `interactive`;
  - `judge/internal/runner/runner.go` (`Judge`);
  - `judge/internal/api/client.go`: `Fetch` sends `features`;
  - `judge/internal/worker/worker.go`: it passes `[]string{"interactive"}`, and updates the `API` interface's `Fetch` signature and its fakes.
- Create: `judge/internal/runner/testdata/guess.cpp` (the interactor) and solutions `guess-ok.cpp`, `guess-noflush.cpp` and `guess-wrong.cpp`.
  - The interactor reads `n` from `input`, answers each `? x` with `<`, `>` or `=`, and allows at most 20 guesses.
  - `guess-ok.cpp` binary-searches and flushes; `guess-noflush.cpp` does the same without flushing; `guess-wrong.cpp` answers `! 1` at once.

**Interfaces:**
- Consumes: Task 3's `RunSpec.StdinFile` and `RunSpec.StdoutFile`; `checker.Interpret`; `toResult`'s verdict mapping for the program's own run.
- Produces:

```go
// combine applies the plan's verdict rule (Spec) to one testcase's two runs.
// programEnd is the program's verdict as toResult would give it without a checker
// (judge.Accepted for a normal exit); outcome is checker.Interpret of the interactor's run.
func combine(program sandbox.Result, programEnd judge.Verdict, interactor sandbox.Result, outcome checker.Outcome) checker.Outcome
// interact runs one testcase as an interaction and returns its result.
func (r *Runner) interact(task judge.Task, spec config.LanguageSpec, root, interactorBox string, testcase judge.Testcase, inputPath, answerPath string) judge.TestResult
```

- [ ] **Step 1: Write the failing table test** for `combine`, one row per rule, plus the Review Focus cases:
  - interactor `Exited 3` with "FAIL bad input" → `JudgeError`;
  - interactor killed by signal → `JudgeError`;
  - program `TimeLimit` and interactor `Exited 8` ("unexpected eof") → `TimeLimitExceeded`;
  - program `MemoryLimit` → `MemoryLimitExceeded`;
  - program `Signaled SIGSEGV` and interactor `Exited 8` → `RuntimeError`;
  - program `Signaled SIGSEGV` and interactor `Exited 0 "ok"` → `RuntimeError`;
  - program `Signaled SIGPIPE` and interactor `Exited 1 "wrong answer"` → `WrongAnswer`;
  - program `Exited 1` (Python `BrokenPipeError`) and interactor `Exited 1` → `WrongAnswer`;
  - both normal and interactor `Exited 7 "points 0.5"` → `WrongAnswer` with score 0.5;
  - both normal and interactor `Exited 0` → `Accepted` with score 1.
- [ ] **Step 2:** Run `go test -C judge ./internal/runner/ -run TestCombine`. Expected: FAIL to compile.
- [ ] **Step 3:** Implement `combine`.
- [ ] **Step 4:** Rerun it. Expected: PASS.
- [ ] **Step 5: Write the failing jail tests** in `runner_test.go`, following its existing checker cases for compiling with testlib. Use a task with `Interactive: true`, the interactor as `Checker`, one testcase with input `37` and an empty answer:
  - `guess-ok.cpp` → `Accepted`;
  - `guess-noflush.cpp` → `TimeLimitExceeded`, finishing within the program's wall limit plus 3 s;
  - `guess-wrong.cpp` → `WrongAnswer`.
  - **Client:** `client_test.go` checks that the fetch body has `"features":["interactive"]`.
- [ ] **Step 6:** Run `go test -C judge ./...`. Expected: FAIL.
- [ ] **Step 7: Implement `interact`** and call it from `Judge` when `task.Interactive`.
  - **Pipes:** make two `os.Pipe()`s. The program gets `StdinFile = toProgram.read` and `StdoutFile = toInteractor.write`; the interactor gets the other two ends.
  - **Running:** start both `Run`s in goroutines and wait for both with a `sync.WaitGroup`.
  - **The interactor's box:**
    - it's `<task>/interactor/`, prepared like `checkerBox`;
    - it holds the binary, `input` and `answer`, placed with `place`;
    - its stderr goes to `<task>/io/interactor.log`;
    - the program's stderr goes nowhere, as today.
  - **The result:** the message is the interactor's message; the time and memory are the program's.
- [ ] **Step 8:** Run `go test -C judge ./... && pnpm lint:judge && sh judge/scripts/coverage.sh`. Expected: PASS.
- [ ] **Step 9:** Commit `feat(judge): interactive testcases`.

### Task 5: Docs and an end-to-end check

**Files:**
- Create: `docs/diving-deeper/interactive-problems.md`
- Modify: `docs/overall-structure.md`, `docs/diving-deeper/checkers.md`, `docs/diving-deeper/judge-machines.md`, `docs/reference/contract.md`, `docs/reference/problem-package.md`, `apps/web/scripts/e2e.mjs`

- [ ] **Step 1:** Add to `e2e.mjs`:
  - create a problem;
  - turn "Interactive" on and paste the `guess.cpp` interactor;
  - upload a zip with `1.in` = `37` and an empty `1.ans`;
  - submit `guess-ok.cpp` and wait for Accepted;
  - submit `guess-noflush.cpp` and wait for Time Limit Exceeded.

  Read the C++ files from `judge/internal/runner/testdata/`.
- [ ] **Step 2:** With the stack up (`sh docker/prod.sh`), run `pnpm test:e2e`. Expected: the new checks pass.
- [ ] **Step 3: Write the docs page.** It covers:
  - what students see;
  - the interactor's argv and streams;
  - the verdict rule, as the four ordered lines from Spec;
  - the limits;
  - flushing in C++ (`std::endl` or `fflush(stdout)`) and Python (`print(..., flush=True)`);
  - a complete guessing-game interactor, `guess.cpp`.

  In `judge-machines.md`, say that judges announce `interactive`, and that an older judge never receives interactive submissions.
- [ ] **Step 4:** Run `pnpm lint && pnpm test`. Expected: PASS.
- [ ] **Step 5:** Commit `docs: interactive problems`.
