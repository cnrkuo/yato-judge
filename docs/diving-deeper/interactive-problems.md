# Writing an interactive problem

## Intent

Some problems cannot be checked after the fact: the submission has to talk to the problem while it runs. A guessing game, a query-and-answer task or a simulation with hidden state needs an **interactor**, a program that reads the submission's questions and answers them. This topic covers what students see, how the interactor talks to the submission, the verdict rule, the limits, and how to write one with testlib.h.

## Design decisions

**An interactive problem is a flag on the problem.** The `interactive` switch in the problem editor turns the existing checker source into an interactor. The source stays in the same field, so there is still one piece of C++ per problem, and an interactive problem saved without source is refused with *An interactive problem needs its interactor's source*.

**The interactor runs as `./interactor input /tmp/tout answer`.** `input` is the testcase's `.in` file and `answer` its `.ans` file, which may be empty. `/tmp/tout` is testlib's output file; nothing reads it afterwards, because no separate checker runs.

**Standard streams are the conversation.** The interactor's stdin is the submission's stdout, and its stdout is the submission's stdin. With testlib.h an interactor reads the submission with `ouf` and writes to it with `cout`. Neither program sees the other's files, arguments or memory.

**Two jails, two pipes.** The submission runs in its usual jail and the interactor in a jail of its own, the same box and syscall policy a checker gets. Two pipes join them and nothing else: neither can reach the other's directory, and both start at the same time.

**The first matching rule decides the testcase.**

1. **Judge Error** when the interactor failed: testlib's FAIL (exit 3), any other exit status that is a Judge Error, a signal, or the interactor's own time or memory limit.
2. **The submission's own verdict** when it ran out of time or memory, or made a forbidden call: Time Limit Exceeded, Memory Limit Exceeded or Restricted Function. A program that never flushes, so the two sides wait for each other, is Time Limit Exceeded.
3. **Runtime Error** when the submission crashed and the interactor either accepted or reported `unexpected eof` (exit 8). The crash came first. testlib uses exit 8 only when compiled with `ENABLE_UNEXPECTED_EOF`, so the judge adds `-DENABLE_UNEXPECTED_EOF` to `checker_compile` for interactors.
4. **Otherwise the interactor's outcome**: Accepted, Wrong Answer, Presentation Error, or partial points. A submission killed by SIGPIPE, or one whose write failed because the interactor had already quit, gets the interactor's verdict.

**The two runs have separate limits.** The submission keeps the problem's time and memory limits and the usual wall limit of `2 × time + 1000 ms`. The interactor gets the checker's CPU and memory limits, with a wall limit one second past the submission's, so a deadlock always ends with the submission's limit.

**The output limit does not apply.** The submission's output goes through a pipe to the interactor, never to a file, so it can't get Output Limit Exceeded. The pipe buffers at most 64 KiB, and the time limit bounds the rest. A submission that floods the interactor gets the interactor's verdict.

**Interactive problems never compare expected output.** `strict_output` does not apply, and `.ans` files may be empty; only the interactor decides.

**Packages name the source by file.** A `yato/1` package holding `interactor.cpp` imports as an interactive problem, and an empty `interactor.cpp` is refused; one holding both `checker.cpp` and `interactor.cpp` is refused. The manifest has no key for it.

**An older judge never receives one.** Judges announce the `interactive` feature on every fetch, and the API hands an interactive submission only to a judge that announced it. A judge without the feature gets the submission back in the queue for a newer machine.

## What students see

The submission box is ordinary: they write a program, choose a language and submit. The problem page's Details card says **Interactive** instead of the checker description, and the statement must explain the conversation in words, since students never see the interactor's source. The judge's messages are the interactor's own: testlib's `quitf` message appears with the verdict, and a partial score shows as Wrong Answer with its fraction.

## API walkthrough

**`problem.interactive`** is part of `ProblemSchema` and travels with every problem read. **`problem.update`** accepts it with the checker source; setting it on a problem whose resulting source is empty is a bad request.

**`problem.importPackage`** reads `interactor.cpp` into `checker` and sets `interactive`; **`problem.exportPackage`** writes the source back under `interactor.cpp` when the problem is interactive.

**`judge.fetch`** takes `features: ["interactive"]` from a judge. **`JudgeTaskSchema.interactive`** tells the judge that the checker is an interactor, and the task's expected outputs are then unused.

## Writing the interactor

The interactor is C++ with testlib.h. Start with `registerInteraction(argc, argv)`, read the testcase from `inf`, read the submission from `ouf`, and write to it on `cout`. Every write to the submission must end with a newline and be flushed, or the two programs wait for each other.

A complete guessing game: the submission may ask `? x` at most twenty times and is told `<`, `>` or `=`; it then answers `! x`.

```cpp
#include "testlib.h"
#include <iostream>
#include <string>

int main(int argc, char* argv[]) {
  registerInteraction(argc, argv);
  const int n = inf.readInt(1, 1000000, "n");
  for (int questions = 0;; ++questions) {
    const std::string kind = ouf.readWord();
    if (kind == "!") {
      const int answer = ouf.readInt(1, 1000000, "answer");
      if (answer == n) quitf(_ok, "found %d in %d questions", n, questions);
      quitf(_wa, "%d is not the number", answer);
    }
    if (kind != "?") quitf(_pe, "unexpected token %s", kind.c_str());
    if (questions == 20) quitf(_wa, "too many questions");
    const int guess = ouf.readInt(1, 1000000, "guess");
    if (guess == n) {
      std::cout << "=" << std::endl;
    } else if (guess < n) {
      std::cout << ">" << std::endl;
    } else {
      std::cout << "<" << std::endl;
    }
  }
}
```

The answer is not a question, so the limit is checked only when a twenty-first `?` arrives. What the submission sends is never a reason for `_fail`: that means the problem itself is broken and gives a Judge Error. Use `_wa` or `_pe` instead.

A correct submission binary-searches and sends its final answer:

```cpp
#include <iostream>

int main() {
  int low = 1, high = 1000000;
  while (low <= high) {
    const int mid = (low + high) / 2;
    std::cout << "? " << mid << std::endl;
    char answer = '?';
    std::cin >> answer;
    if (answer == '=') {
      std::cout << "! " << mid << std::endl;
      return 0;
    }
    if (answer == '>') low = mid + 1;
    else high = mid - 1;
  }
  return 1;
}
```

## Flushing

**C++:** `std::endl` writes a newline and flushes; `std::cout << '\n' << std::flush` or `fflush(stdout)` does the same. A `'\n'` alone is not enough when stdout is a pipe, and reading from `std::cin` flushes `std::cout` only while the two are tied; a program that untied them must flush itself. This is the usual reason an otherwise correct interactive solution times out.

**Python:** `print(..., flush=True)` or `sys.stdout.flush()` after every prompt. Without it the text stays in the interpreter's buffer until the program ends, which is too late.

**Java:** `System.out` needs no flush. A `PrintWriter` or `BufferedWriter` around it does: call `flush()` after every prompt.

**The interactor:** every message to the submission flushes; testlib's `cout << ... << std::endl` does so.

## Limits

**The submission** keeps the problem's time limit and memory limit; its output limit does not apply, because its output goes through a pipe to the interactor rather than to a file. Its wall limit is the time limit doubled plus one second.

**The interactor** runs with `checker_time_ms` of CPU and `checker_memory_kb`, and with a wall limit one second past the submission's. Its output is capped like a checker's, and it may use the build syscall policy but never leave its jail.

**Partial credit** comes from testlib's `quitp`: the interactor's message and fraction travel back as the testcase's score, exactly as a checker's would.

## Failure modes

**The interactor fails to compile.** The whole submission is a Judge Error naming the checker compile failure, as with a bad checker.

**The interactor blocks without reading.** The submission's wall limit ends it first; the verdict is Time Limit Exceeded for the submission, not a Judge Error.

**The interactor quits while the submission is writing.** The write fails or the submission receives SIGPIPE, and the interactor's verdict is used; a wrong answer is not turned into a Runtime Error.

**The submission exits before reading a reply.** The interactor runs with SIGPIPE ignored, so its write fails and it carries on: its next read meets end-of-file, and it still gives a verdict.

**The submission crashes before asking anything.** The interactor reads end-of-file and reports `unexpected eof`, and the verdict is Runtime Error.
