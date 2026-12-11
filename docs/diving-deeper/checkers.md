# Writing a problem's own checker

## Intent

How a problem grades its own answers beyond file comparison: the checker's source, the testlib conventions it follows, and how the judge compiles, caches and sandboxes it. Setters whose answers involve floating point, interleaving output or special judges need this.

## Design decisions

**A checker is C++ source stored with the problem.** It lives in the problem's `checker` field, at most 100 000 characters, and normally includes testlib.h. Editors only ever see the source, since contestants could read the expected answers' logic out of it. An empty field means the judge compares files itself.

**A checker runs with three file arguments.** The judge runs it as `checker <input> <output> <answer>`: the testcase's input, the program's captured output, and the expected output. All three are files placed in the checker's box.

**The exit status carries the verdict.** The conventions follow testlib.h: 0 means ok and earns Accepted, 1 or 8 means wrong answer or unexpected eof and earns Wrong Answer, 2 or 4 means wrong output format and earns Presentation Error, and 3 means FAIL. Any other status is a Judge Error.

**Partial credit travels in the checker's stderr.** A line starting with `points X` awards the fraction X of the testcase's score, and `partially correct (N)` awards N/200. A full mark becomes Accepted and anything less becomes Wrong Answer. The testlib label that testlib checkers print is stripped, and the rest of stderr becomes the result's message.

**A compiled checker is cached by its hash.** The cache key combines the SHA-256 of the source with a fingerprint of the compile command and of testlib.h's content, so a judge with different compiler flags or a different testlib version builds a different binary from the same source. The binary is written by copy and rename, so a crash never leaves half a binary for a later run to execute.

**Each testcase gets a fresh checker jail.** The checker runs in its own sandbox after each testcase, the same jail machinery a submission gets, with its own box. Nothing survives from one testcase to the next.

**The checker sees only one testcase's files.** Its box holds the binary and exactly three files: the input, the program's output, and the answer. The judge's cache, the captured streams, its config and its token sit outside the jail.

**Checkers get their own time and memory limits.** The defaults are ten seconds of CPU and one MiB of memory, with the wall clock as a doubled backstop. A checker is trusted code, but it stays bounded, so a runaway checker cannot stall the queue.

**A failing checker becomes a Judge Error.** A timeout, an OOM kill, a crash, an unexpected exit status or a FAIL all produce Judge Error with the reason in the message. A bug in the checker never becomes a contestant's Wrong Answer, and the setter sees the failure and fixes it.

**An empty checker compares the files itself.** Without checker source the judge falls back to the built-in comparison, strict or lenient, which the scoring topic covers.

## API walkthrough

### Writing a checker

**`checker`** on the problem update schema holds the C++ source, normally starting with `#include <testlib.h>`, at the same 100 000-character cap a submission gets. The problem page returns the source only to editors, and `hasChecker` tells the page whether the judge delegates the comparison.

**`testlib.h`** ships with the judge image at a configured path, downloaded at a pinned version when the image is built. The judge warns at startup when the file is missing, and checkers that include it will not compile without it. Checkers that do not include it build regardless.

### Compiling and caching

**`compiledChecker`** builds the source once per hash and returns the cached path. On a miss it makes a temporary directory in the work dir, compiles under the configured checker command with the build policy, and stores the binary under its cache key.

**`buildID`** fingerprints the compile command and testlib.h's content into the cache key, chained through FNV-1a. Two judges sharing a cache volume but differing in compiler flags or testlib version never reuse each other's binaries.

**The cached binary is written by copy and rename.** The binary lands in a staging directory first and is renamed to its cache path, so a crash mid-write cannot leave a half binary where the next run would find it.

### Running one testcase

**`runChecker`** places the binary and the three files in the checker's box, then runs `./checker input output answer` in a fresh jail with stderr captured to a log file beside the streams.

**`place`** hands the files to the checker's box. It gives the source a read bit for the checker's user, then hard links it when both sides share a filesystem and copies it otherwise, because the checker's jail runs as another user and cannot be given files from the judge's private directories directly.

**The checker's jail allows the build syscall policy.** Checkers are trusted code like compilers: they fork and probe freely but cannot leave the jail. Their working directory is read-only and their output is capped at one MiB.

### Reading the result

**`Interpret`** maps the exit status and the stderr to an outcome. It reads the scores carried in the text first, `points X` and `partially correct (N)`, then strips the testlib label, and then switches on the exit code as the conventions above describe.

**`Outcome`** carries the verdict, the score fraction from 0 to 1, and the message. A full mark becomes Accepted, less becomes Wrong Answer, and the message is the checker's own stderr text with its label removed.

**`Compare`** decides runs when a problem has no checker: the default file comparison that the scoring topic covers.

### Bounding the checker

**`CheckerTimeMs` and `CheckerMemoryKb`** bound one checker run, at 10 000 ms of CPU and 1 MiB by default, with the wall clock doubled as a backstop. Exceeding either fails the testcase as a Judge Error rather than hanging the run.

**The checker's stderr** becomes the result's message once `Interpret` strips the label. A checker that says nothing on success leaves an empty message, and a checker whose verdict surprises the setter leaves its own words behind.

## Interactive problems

An interactive problem reuses the checker field: its source is an **interactor**, and the problem's `interactive` flag tells the judge so. The same compile step, cache key and jail apply. What changes is the run: the interactor reads the submission's output from its stdin and writes to the submission on its stdout, and no separate checker runs afterwards. Its exit status is still read by `Interpret`, and partial points still travel in its stderr. The [interactive problems](interactive-problems.md) topic covers the conversation, the two-jail setup and the combined verdict rule.