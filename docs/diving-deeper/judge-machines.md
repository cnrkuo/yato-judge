# Adding and tuning judge machines

## Intent

How judging capacity works on one machine and across a fleet: registering a judge, its config file, the toolchains it reports and the features it announces, the long-poll protocol, and the cgroup and log details an operator meets first. Teachers running the bundled judge and operators adding machines both need this.

## Design decisions

**A judge machine is a row with a token.** The `judges` table holds the machine's name, the SHA-256 of its token, an enabled flag, its last sighting, and the languages it reported. Nothing else identifies a machine, so a row can be paused or deleted without touching the daemon.

**Tokens are shown exactly once.** `admin.createJudge` answers with the machine and its plaintext token, and the API stores only the hash. The admin page shows the token a single time, so losing it means deleting the machine and creating a new one. The bundled judge takes its token from the environment instead.

**Judges announce the languages they can run.** Each fetch carries the languages whose toolchain works, and the API stores them on the machine's row. A machine without, say, libc++, is never handed Clang submissions to fail as compile errors, and the admin page shows what each machine can run. The same fetch also carries the features it can run and a per-variant report: for each variant, its toolchain and version (GCC, Clang, CPython, PyPy or OpenJDK, found by probing the program the variant's compile command runs) and the compile command from the machine's config. A program the judge does not recognize, such as a wrapper script, is reported with its command and no version.

**The About page reads the latest report.** The API stores each judge's most recent per-variant report on its row, and the About page shows one card per enabled machine that has reported: its name, whether it is online or when it was last seen, and each variant it announces under its language, with toolchain and version. Opening a variant shows its compile command, with the program and any argument that is itself an absolute path reduced to its file name, so the public page does not reveal the machine's install layout; run commands are never shown. A fetch that omits the report leaves the previous one unchanged, and a machine on an older judge, which sends no per-variant report, still lists its variants, without details.

**A judge also announces features, and interactive problems need one.** Every fetch carries `features: ["interactive"]` from a current daemon. The API hands an interactive submission only to a judge that announced it; an older judge, which ignores the task's `interactive` field and would run the interactor as a checker, gets the submission back in the queue for a newer machine, just as it does for a language it lacks. The list belongs to the daemon rather than to the config file, so there is nothing to switch on: a machine either runs a build that announces the feature or it does not, and until one that does polls, an interactive submission keeps waiting. A mixed fleet therefore upgrades safely, and the [interactive problems](interactive-problems.md) topic describes what a judge does with one.

**Toolchain probes run at startup.** Before accepting work, the daemon compiles and runs a hello-world sample per language inside the sandbox. The C++ sample pulls in `<iostream>` and `<vector>`, which catches a missing libc++ that a bare "hello world" would miss. A language whose probe fails is dropped from the announcement with its reason logged.

**One judge works one submission at a time.** The worker loop is sequential: fetch, judge every testcase, report, repeat. The poll interval, one second by default, is the least gap between fetches that come back empty. A `--once` run judges a single submission and exits, which the self-test and the tests use.

**The claim prevents double judging.** The database decides who judges: a conditional update succeeds only while the submission still waits, so a duplicate or outdated queue message claims nothing. A judge that hangs up mid-claim gets its task handed back at once, and a claim that expires is re-queued by the sweeper.

**Testdata is cached by content hash.** The judge downloads each testcase file once per hash into its cache directory, verifies the SHA-256, and renames it into place, so a cache entry is never truncated or wrong. Compiled checkers are cached the same way. Several judges may share one cache volume safely.

**Memory limits need a delegated cgroup.** The entrypoint runs as root only long enough to delegate a cgroup v2 subtree, then drops to an unprivileged uid with no capabilities. A judge that cannot get a cgroup carries on with rlimits only and logs the warning, because one huge allocation may then be judged RE instead of MLE.

**Logs rotate on their own.** The log writer rotates at ten MiB and keeps four older generations, safe for several processes sharing a directory. Failed writes drop the line rather than stop the judge, and a crash's output lands in the same file, so the last words before a panic are kept.

## API walkthrough

### Registering a machine

**`admin.createJudge`** makes a machine from a name and answers with the machine and its plaintext token, once. The token goes to the daemon as `YATO_JUDGE_TOKEN` or the config file's `token` key.

**`BundledJudge`** registers the judge that ships with the deployment. `BUNDLED_JUDGE_TOKEN`, at least 32 characters, creates or re-keys the judge named by `BUNDLED_JUDGE_NAME`, so the compose judge container logs in without anyone creating it in the admin UI. Deleting the bundled judge while the variable is set recreates it at the next start.

**`admin.setJudgeEnabled`** pauses a machine without deleting it: a disabled judge's token fails authentication, and its fetches are refused.

**`admin.deleteJudge`** removes a machine and its token hash for good.

**`JudgeRepository`** stores the machines: names, token hashes, the enabled flag, `lastSeenAt`, the languages of the last fetch, and the per-variant report from it (toolchain, version and compile command).

### Running the daemon

**`yato-judge`** is the entry point. It parses `--config` and `--once`, loads the configuration, prepares the work and cache directories, configures and probes the sandbox, reports each variant's toolchain, version and compile command, and runs the worker loop. A stop signal cuts a held fetch short, while a submission being judged is still finished and reported.

**`config.Load`** layers three sources: the built-in defaults, then a JSON file that allows comments, then `YATO_API_URL`, `YATO_JUDGE_TOKEN` and `YATO_CGROUP_ROOT` from the environment. A language in the file replaces the built-in one whole. The loader validates the token, the language specs and the paths before the daemon starts.

**The startup probe** runs `/bin/cat` on a small file through the jail before any work is accepted. It catches a missing or broken nsjail, a kernel without user namespaces, and the classic misconfiguration where the jail cannot reach the work directory because a parent directory is not searchable by the submissions' uid.

**`worker.Work`** is the loop: fetch, judge with the runner, report, repeat until stopped. An error is logged and retried after three seconds, and a fetch cut short by a stop signal counts as stopping rather than failing.

**`api.Client`** implements the four procedures as JSON POSTs with the bearer token. A fetch's body names the languages the machine can run and the features it has, which is what the API dispatches on. Its timeouts are tuned so a long poll's silence is never mistaken for a failure, and a response read that stalls on a slow disk does not count as the API going quiet.

### Tuning a machine

**`Config`** carries every setting of one machine: the API address and token, the work, cache and log directories, the poll timings, the run uid and gid, the nsjail and init paths, the cgroup options, the output, compile and checker limits, and the language map.

**`languages`** maps each contract language id to its source filename, compile command and run command. The defaults cover C, C++17 and C++23 with both GCC and Clang, Python 3 and PyPy3 with a byte-compile step that surfaces syntax errors as compile errors, and Java 21 and Java 25 from Debian's OpenJDK packages. A config file overrides or extends the map.

**C++ is compiled for the machine it runs on.** The four C++ variants pass `-march=native`, so the compiler uses every instruction the judge's CPU has, and the same program can run faster on one machine than on another. They also pass `-ffp-contract=off`, because a compiler that may use fused multiply-add rounds `a*b + c` once instead of twice, and `b*b - a*c` could come out just below zero on some machines where it is zero on others; keep it next to `-march=native` in a command of your own. The checker command leaves `-march=native` out: a compiled checker is cached, and judges with different CPUs may share that cache.

**PyPy3 trades memory for speed.** It runs long loops many times faster than Python 3, but a trivial program already uses about 52 MB, so it cannot pass a problem limited to 50 MB or less. The default command sets `PYPY_GC_NURSERY=4M`, because PyPy otherwise sizes that buffer from the CPU's cache and the same program would use more memory on some machines than on others; keep it in a command of your own. Debian's PyPy implements Python 3.12, so newer syntax is a compile error there. On a judge without a memory cgroup, `sys.setrecursionlimit(10**6)` fails in PyPy3 under the default memory limit, because PyPy reserves over 1 GB of address space for it and rlimits cap that; the submission is judged RE. With a cgroup only memory in use counts, so the same program runs.

**Java gets a heap that fits the problem.** The JVM cannot see the memory limit, so the judge sets the heap through `JDK_JAVA_OPTIONS`: the limit minus 48 MB, which is left for the JVM itself, and at least 16 MB; a `-Xmx` in a command of your own wins. A trivial program already uses about 40 MB, so Java cannot pass a problem limited to 32 MB. A program that runs out of heap exits with status 3, which the judge reads as MLE, so one that calls `System.exit(3)` itself gets the same verdict. Endless recursion is MLE as well at the default limit, because reporting an overflow of its 64 MB stack takes the JVM about 320 MB.

**A judge without a memory cgroup does not offer Java.** The JVM reserves more address space than rlimits allow, so its probe fails at startup and the log says so. Java submissions then wait in the queue until a judge that offers Java polls.

**`WorkDir`** holds one directory per task, with the box, the io files and the checker's box, and is removed after the task. Judges sharing a volume use uniquely named temporary directories, so two machines with the same pid never collide.

**`CacheDir`** holds the content-addressed testdata and the compiled checkers. It is the judge's private directory at mode 0700, and no submission ever sees inside it.

**The compile limits** bound every build: fifteen seconds of CPU with the wall clock doubled, two GiB of memory, up to 256 MiB of compiler output, 512 MiB of /tmp for the compiler's intermediate files, and at least 256 processes so linkers can fork freely.

### Watching a fleet

**`JudgeMachineSchema`** describes what the admin page shows: the name, the enabled flag, the reported languages, the online flag, the last sighting and the creation time.

**A fetch marks its judge seen.** Every pass of the fetch loop touches the judge's row with the current time and its languages, at least every ten seconds while the request is held open.

**`JUDGE_ONLINE_WITHIN_MS`** sets the offline threshold at thirty seconds. A judge polls about once a second, so silence for thirty seconds means the machine is gone. The admin page and the About page's Online/Offline badge both use this threshold.

**`JudgeSweeper`** re-queues work a judge abandoned: claims older than `JUDGE_TIMEOUT_SEC` go back to waiting, and waiting submissions with an empty judge queue get their tasks issued again.