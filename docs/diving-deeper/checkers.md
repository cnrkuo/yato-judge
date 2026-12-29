# Writing a problem's own checker

## Intent

This page describes how a problem grades its own answers when a file comparison is not enough. It covers the checker's source, the testlib conventions that the checker follows, and how the judge compiles, caches and sandboxes it. Setters need this for answers that involve floating point, interleaving output or special judges.

## Design decisions

**A checker is C++ source stored with the problem.** The source is in the problem's `checker` field. It has at most 100 000 characters and normally includes testlib.h. Only editors see it, because participants could read the logic of the expected answers in it. If the field is empty, the judge compares files itself.

**A checker runs with three file arguments.** The judge runs it as `checker <input> <output> <answer>`. These are the testcase's input, the program's captured output, and the expected output. The judge places all three files in the checker's box.

**The exit status carries the verdict.** The conventions follow testlib.h:

- 0 means ok and gives Accepted.
- 1 or 8 means wrong answer or unexpected eof, and gives Wrong Answer.
- 2 or 4 means wrong output format and gives Presentation Error.
- 3 means FAIL and gives Judge Error.
- Any other status gives Judge Error.

**Partial credit travels in the checker's stderr.** If the text starts with `points X`, the testcase earns the fraction X of its score. If the text starts with `partially correct (N)`, the testcase earns N/200 of its score. A full mark becomes Accepted, and anything less becomes Wrong Answer. The judge strips the label that testlib checkers print. The rest of stderr becomes the result's message.

**The judge caches a compiled checker by its hash.** The cache key combines the SHA-256 of the source with a fingerprint of the compile command and of testlib.h's content. Thus a judge with different compiler flags or a different testlib version builds a different binary from the same source. The judge writes the binary by copy and rename, so a crash never leaves half a binary for a later run to execute.

**Each testcase has a fresh checker jail.** The checker runs in its own sandbox after each testcase, with its own box. The jail machinery is the same as for a submission. Nothing survives from one testcase to the next.

**The checker sees only one testcase's files.** Its box holds the binary and exactly three files: the input, the program's output and the answer. The judge's cache, the captured streams, its config and its token are outside the jail.

**Checkers have their own time and memory limits.** The defaults are ten seconds of CPU and 1 GiB of memory. The wall-clock limit is twice the CPU limit, as a backstop. A checker is trusted code, but it stays bounded, so a runaway checker cannot stall the queue.

**A failing checker becomes a Judge Error.** A timeout, an out-of-memory kill, a crash, an unexpected exit status and a FAIL all give Judge Error, with the reason in the message. A bug in the checker never becomes a participant's Wrong Answer. The setter sees the failure and can fix it.

**Without a checker, the judge compares the files itself.** If there is no checker source, the judge uses the built-in comparison, strict or lenient. The scoring topic covers it.

## API walkthrough

### Writing a checker

**`checker`** on the problem update schema holds the C++ source, which normally starts with `#include <testlib.h>`. It has the same limit of 100 000 characters as a submission. The problem page returns the source only to editors. `hasChecker` tells the page if the judge delegates the comparison.

**`testlib.h`** ships with the judge image at a configured path. The image build downloads a pinned version. If the file is missing, the judge warns at startup, and checkers that include it do not compile. Checkers that do not include it still compile.

### Compiling and caching

**`compiledChecker`** builds the source once per hash and returns the cached path. If the cache does not have the binary, the function makes a temporary directory in the work directory. It compiles the source there, with the configured checker command and the build policy. Then it stores the binary under its cache key.

**`buildID`** fingerprints the compile command and testlib.h's content into the cache key, chained through FNV-1a. Two judges can share a cache volume but have different compiler flags or testlib versions. They never use each other's binaries.

**The judge writes the cached binary by copy and rename.** The binary first goes to a staging directory. The judge then renames it to its cache path. Thus a crash in the middle of the write cannot leave half a binary where the next run would find it.

### Running one testcase

**`runChecker`** places the three files beside the binary in the checker's box. Then it runs `./checker input output answer` in a fresh jail, and captures stderr to a log file beside the streams.

**`place`** puts the files into the checker's box. It gives the source a read bit for the checker's user. If both sides share a filesystem, it makes a hard link, and otherwise it copies the file. This step is necessary because the checker's jail runs as another user. That user cannot receive files from the judge's private directories directly.

**The checker's jail allows the build syscall policy.** Checkers are trusted code, like compilers. They fork and probe freely but cannot leave the jail. Their working directory is read-only, and their output is limited to one MiB.

### Reading the result

**`Interpret`** maps the exit status and the stderr text to an outcome, in this order:

1. It reads the scores that the text carries, `points X` and `partially correct (N)`.
2. It strips the testlib label.
3. It reads the exit status, as the conventions above describe.

**`Outcome`** carries the verdict, the score fraction from 0 to 1, and the message. A full mark becomes Accepted, and less becomes Wrong Answer. The message is the checker's own stderr text without its label.

**`Compare`** decides runs when a problem has no checker. It is the default file comparison that the scoring topic covers.

### Bounding the checker

**`CheckerTimeMs` and `CheckerMemoryKb`** bound one checker run. The defaults are 10 000 ms of CPU and 1 GiB, with twice the CPU limit on the wall clock as a backstop. If the checker exceeds a limit, the testcase is a Judge Error, and the run does not hang.

**The checker's stderr** becomes the result's message after `Interpret` strips the label. A checker that says nothing on success leaves an empty message. If a checker's verdict surprises the setter, its own words are in the message.

## Interactive problems

An interactive problem uses the same checker field. Its source is an **interactor**, and the problem's `interactive` flag tells the judge so. The same compile step, cache key and jail apply. Only the run is different. The interactor reads the submission's output from its stdin and writes to the submission on its stdout. No separate checker runs afterwards.

`Interpret` still reads the exit status, and partial points still travel in stderr. The [interactive problems](interactive-problems.md) topic covers the conversation, the two-jail setup and the combined verdict rule.
