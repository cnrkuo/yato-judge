# Adding and tuning judge machines

## Intent

This page explains how judging capacity works on one machine and across a fleet. It covers how you register a judge, its config file, the toolchains that it reports, the features that it announces, and the long-poll protocol. It also covers the cgroup and log details that an operator meets first. Teachers who run the bundled judge and operators who add machines both need this.

## Design decisions

**A judge machine is a row with a token.** The `judges` table holds its name, the SHA-256 of its token, an enabled flag, the time of its last fetch, and its reported languages. Nothing else identifies a machine. Thus you can pause or delete a row and do not have to touch the daemon.

**The site shows a token exactly once.** `admin.createJudge` answers with the machine and its plaintext token, and the API stores only the hash. The admin page shows the token a single time. If you lose it, you must delete the machine and create a new one. The bundled judge takes its token from the environment instead.

**Judges announce the languages that they can run.** Each fetch carries the languages whose toolchain works, and the API stores them on the machine's row. Thus a machine without, for example, libc++ never receives Clang submissions that would fail as compile errors. The admin page shows what each machine can run.

The same fetch also carries the features that the machine can run, and a report for each variant. The report has two parts:

- The toolchain and its version: GCC, Clang, CPython, PyPy or OpenJDK. The judge probes the program that the variant's compile command runs.
- The compile command from the machine's config.

If the judge does not recognize a program, such as a wrapper script, it reports the command and no version.

**The About page reads the latest report.** The API stores each judge's most recent per-variant report on its row. The About page shows one card for each enabled machine that sent a report. The card has the machine's name, and says if the machine is online or when it was last seen. It lists each variant that the machine announces under its language, with toolchain and version.

If you open a variant, you see its compile command. The page reduces the program, and any argument that is itself an absolute path, to its file name. Thus the public page does not reveal the machine's install layout. The page never shows run commands.

A fetch that omits the report leaves the previous one unchanged. A machine on an older judge sends no per-variant report. The page still lists its variants, without details.

**A judge also announces features, and interactive problems need one.** Every fetch from a current daemon carries `features: ["interactive"]`. The API gives an interactive submission only to a judge that announced it. An older judge ignores the task's `interactive` field and would run the interactor as a checker. For such a judge, the submission goes back to the queue for a newer machine, as it does for a language that the judge lacks.

The list belongs to the daemon and not to the config file, so there is nothing to enable. A machine either runs a build that announces the feature or it does not. An interactive submission waits until a judge with the feature polls. Thus a mixed fleet upgrades safely. The [interactive problems](interactive-problems.md) topic describes what a judge does with such a submission.

**Toolchain probes run at startup.** Before the daemon accepts work, it compiles and runs a hello-world sample per language inside the sandbox. The C++ sample includes `<iostream>` and `<vector>`. Thus it catches a missing libc++, which a bare "hello world" would miss. If a language's probe fails, the daemon drops that language from the announcement and logs the reason.

**One judge works on one submission at a time.** The worker loop is sequential: fetch, judge every testcase, report, repeat. The poll interval, one second by default, is the least gap between fetches that come back empty. A `--once` run judges a single submission and exits. The self-test and the tests use it.

**The claim prevents double judging.** The database decides who judges. A conditional update succeeds only while the submission still waits, so a duplicate or outdated queue message claims nothing. If a judge disconnects in the middle of a claim, its task goes back immediately. If a claim expires, the sweeper queues the submission again.

**The judge caches testdata by content hash.** It downloads each testcase file once per hash into its cache directory. It checks the SHA-256 and then renames the file into place, so a cache entry is never truncated or wrong. It caches compiled checkers in the same way. Several judges may share one cache volume safely.

**Memory limits need a delegated cgroup.** The entrypoint runs as root only long enough to delegate a cgroup v2 subtree. Then it changes to an unprivileged uid with no capabilities. If the judge cannot have a cgroup, it continues with rlimits only and logs a warning. In that case, one huge allocation may be judged RE instead of MLE.

**Logs rotate on their own.** The log writer rotates at ten MiB and keeps four older generations. This is safe for several processes that share a directory. If a write fails, the writer drops the line, and the judge does not stop. A crash's output goes to the same file, so the last words before a panic stay there.

## API walkthrough

### Registering a machine

**`admin.createJudge`** makes a machine from a name and answers with the machine and its plaintext token, once. Give the token to the daemon as `YATO_JUDGE_TOKEN` or as the config file's `token` key.

**`BundledJudge`** registers the judge that ships with the deployment. `BUNDLED_JUDGE_TOKEN` has at least 32 characters. It creates the judge that `BUNDLED_JUDGE_NAME` names, or replaces that judge's key. Thus the compose judge container can log in, and nobody must first create the judge in the admin UI. If you delete the bundled judge while the variable is set, the next start creates it again.

**`admin.setJudgeEnabled`** pauses a machine but does not delete it. A disabled judge's token fails authentication, so the API refuses its fetches.

**`admin.deleteJudge`** deletes a machine and its token hash for good.

**`JudgeRepository`** stores the machines:

- names and token hashes
- the enabled flag
- `lastSeenAt`
- the languages of the last fetch
- the per-variant report from it (toolchain, version and compile command)

### Running the daemon

**`yato-judge`** is the entry point:

1. It parses `--config` and `--once`.
2. It loads the configuration.
3. It prepares the work and cache directories.
4. It configures and probes the sandbox.
5. It reports each variant's toolchain, version and compile command.
6. It runs the worker loop.

A stop signal cuts an open fetch short. A submission that is being judged is still finished and reported.

**`config.Load`** layers three sources, in this order:

1. the built-in defaults
2. a JSON file that allows comments
3. `YATO_API_URL`, `YATO_JUDGE_TOKEN` and `YATO_CGROUP_ROOT` from the environment

A language in the file replaces the built-in one whole. The loader checks the token, the language specs and the paths before the daemon starts.

**The startup probe** runs `/bin/cat` on a small file through the jail before the judge accepts any work. It catches these faults:

- a missing or broken nsjail
- a kernel without user namespaces
- a work directory that the jail cannot reach, because the submissions' uid cannot search a parent directory

**`worker.Work`** is the loop: fetch, judge with the runner, report, repeat until a stop. It logs an error and tries again after three seconds. A fetch that a stop signal cuts short counts as a stop, not as a failure.

**`api.Client`** implements the four procedures as JSON POSTs with the bearer token. A fetch's body names the languages that the machine can run and the features that it has. The API selects the task by them. The timeouts are longer than a long poll, so the client never mistakes the silence of a poll for a failure. If a slow disk delays the read of a response, this does not count as silence from the API.

### Tuning a machine

**`Config`** carries every setting of one machine:

- the API address and token
- the work, cache and log directories
- the poll timings
- the run uid and gid
- the nsjail and init paths
- the cgroup options
- the output, compile and checker limits
- the language map

**`languages`** maps each contract language id to its source filename, compile command and run command. A config file overrides or extends the map. The defaults cover:

- C, C++17 and C++23, with both GCC and Clang
- Python 3 and PyPy3, with a byte-compile step that shows syntax errors as compile errors
- Java 21 and Java 25, from Debian's OpenJDK packages

**The judge compiles C++ for the machine that it runs on.** The four C++ variants pass `-march=native`, so the compiler uses every instruction that the judge's CPU has. Thus the same program can run faster on one machine than on another.

The C++ variants also pass `-ffp-contract=off`. A compiler that may use fused multiply-add rounds `a*b + c` once instead of twice. Then `b*b - a*c` could come out just below zero on some machines where it is zero on others. In a command of your own, keep this flag next to `-march=native`.

The checker command does not have `-march=native`. The judge caches a compiled checker, and judges with different CPUs may share that cache.

**PyPy3 trades memory for speed.** It runs long loops many times faster than Python 3. But a trivial program already uses about 52 MB, so it cannot pass a problem with a limit of 50 MB or less. Debian's PyPy implements Python 3.12, so newer syntax is a compile error there.

The default command sets `PYPY_GC_NURSERY=4M`. Otherwise, PyPy sizes that buffer from the CPU's cache, and the same program would use more memory on some machines than on others. Keep this variable in a command of your own.

On a judge without a memory cgroup, `sys.setrecursionlimit(10**6)` fails in PyPy3 under the default memory limit. PyPy reserves over 1 GB of address space for it, and rlimits cap that. The verdict is then RE. With a cgroup, only memory in use counts, so the same program runs.

**Java has a heap that fits the problem.** The JVM cannot see the memory limit, so the judge sets the heap through `JDK_JAVA_OPTIONS`. The heap is the limit minus 48 MB, which is left for the JVM itself, and at least 16 MB. A `-Xmx` in a command of your own wins. A trivial program already uses about 40 MB, so Java cannot pass a problem with a limit of 32 MB.

If a program uses all of its heap, it exits with status 3, which the judge reads as MLE. Thus a program that calls `System.exit(3)` itself has the same verdict. Endless recursion is MLE too at the default limit, because the JVM needs about 320 MB to report an overflow of its 64 MB stack.

**A judge without a memory cgroup does not offer Java.** The JVM reserves more address space than rlimits allow. Thus its probe fails at startup, and the log says so. Java submissions then wait in the queue until a judge that offers Java polls.

**`WorkDir`** holds one directory per task, with the box, the io files and the checker's box. The judge deletes the directory after the task. Judges that share a volume use temporary directories with unique names, so two machines with the same pid never collide.

**`CacheDir`** holds the content-addressed testdata and the compiled checkers. It is the judge's private directory at mode 0700, and no submission ever sees inside it.

**The compile limits** bound every build:

- fifteen seconds of CPU, with twice that on the wall clock
- two GiB of memory
- up to 256 MiB of compiler output
- 512 MiB of /tmp for the compiler's intermediate files
- at least 256 processes, so that linkers can fork freely

### Watching a fleet

**`JudgeMachineSchema`** describes what the admin page shows:

- the name
- the enabled flag
- the reported languages
- the online flag
- the time when the judge was last seen
- the creation time

**A fetch marks its judge as seen.** While the API holds the request open, it writes the current time and the languages to the judge's row at least every ten seconds.

**`JUDGE_ONLINE_WITHIN_MS`** sets the offline threshold at thirty seconds. A judge that waits for work is seen much more often than that. The admin page and the About page's Online/Offline badge both use this threshold.

**`JudgeSweeper`** queues the work that a judge abandoned. Claims older than `JUDGE_TIMEOUT_SEC` go back to waiting. If the judge queue is empty while submissions wait, the sweeper issues their tasks again.
