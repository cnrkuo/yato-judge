# Writing an interactive problem

## Intent

Some problems cannot be checked after the run, because the submission must talk to the problem while it runs. Examples are a guessing game, a query-and-answer task or a simulation with hidden state. Such a problem needs an **interactor**, a program that reads the submission's questions and answers them.

This topic covers what students see, how the interactor talks to the submission, the verdict rule and the limits. It also shows how to write an interactor with testlib.h.

## Design decisions

**An interactive problem is a flag on the problem.** The `interactive` switch in the problem editor makes the existing checker source an interactor. The source stays in the same field, so each problem still has one piece of C++. YATO refuses to save an interactive problem without source, with the message *An interactive problem needs its interactor's source*.

**The interactor runs as `./interactor input /tmp/tout answer`.** `input` is the testcase's `.in` file. `answer` is its `.ans` file, which may be empty. `/tmp/tout` is testlib's output file. Nothing reads it afterwards, because no separate checker runs.

**Standard streams are the conversation.** The interactor's stdin is the submission's stdout, and its stdout is the submission's stdin. With testlib.h, an interactor reads the submission with `ouf` and writes to it with `cout`. Neither program sees the other's files, arguments or memory.

**Two jails, two pipes.** The submission runs in its usual jail. The interactor runs in a jail of its own, with the same box and syscall policy as a checker. Only two pipes connect them. Neither program can reach the other's directory, and both start at the same time.

**The first matching rule decides the testcase.**

1. **Judge Error** when the interactor failed. This means testlib's FAIL (exit 3), any other exit status that is a Judge Error, a signal, or the interactor's own time or memory limit.
2. **The submission's own verdict** when it ran out of time or memory, or made a forbidden call. The verdict is Time Limit Exceeded, Memory Limit Exceeded or Restricted Function. If a program never flushes, the two sides wait for each other, and the verdict is Time Limit Exceeded.
3. **Runtime Error** when the submission crashed and the interactor either accepted or reported `unexpected eof` (exit 8). The crash came first. testlib uses exit 8 only when compiled with `ENABLE_UNEXPECTED_EOF`. Thus the judge adds `-DENABLE_UNEXPECTED_EOF` to `checker_compile` for interactors.
4. **Otherwise the interactor's outcome**: Accepted, Wrong Answer, Presentation Error or partial points. This rule also covers a submission that SIGPIPE killed, or whose write failed because the interactor had already quit.

**The two runs have separate limits.** The submission keeps the problem's time and memory limits and the usual wall limit of `2 × time + 1000 ms`. The interactor has the checker's CPU and memory limits. Its wall limit is one second longer than the submission's, so a deadlock always ends with the submission's limit.

**The output limit does not apply.** The submission's output goes through a pipe to the interactor, never to a file. Thus Output Limit Exceeded cannot occur. The pipe buffers at most 64 KiB, and the time limit bounds the rest. If a submission floods the interactor, the interactor's verdict applies.

**Interactive problems never compare expected output.** `strict_output` does not apply, and `.ans` files may be empty. Only the interactor decides.

**Packages name the source by file.** A `yato/1` package that holds `interactor.cpp` imports as an interactive problem. The import refuses an empty `interactor.cpp`, and a package that holds both `checker.cpp` and `interactor.cpp`. The manifest has no key for it.

**An older judge never receives an interactive submission.** Judges announce the `interactive` feature on every fetch, and the API gives such a submission only to a judge that announced it. If a judge does not have the feature, the submission goes back to the queue for a newer machine.

## What students see

The submission box is ordinary. Students write a program, select a language and submit. The problem page's Details card says **Interactive** instead of the checker description. The statement must explain the conversation in words, because students never see the interactor's source.

The judge's messages are the interactor's own. testlib's `quitf` message appears with the verdict, and a partial score shows as Wrong Answer with its fraction.

## API walkthrough

**`problem.interactive`** is part of `ProblemSchema` and travels with every problem read. **`problem.update`** accepts it with the checker source. If the problem would then have no source, the update is a bad request.

**`problem.importPackage`** reads `interactor.cpp` into `checker` and sets `interactive`. **`problem.exportPackage`** writes the source back under `interactor.cpp` when the problem is interactive.

**`judge.fetch`** takes `features: ["interactive"]` from a judge. **`JudgeTaskSchema.interactive`** tells the judge that the checker is an interactor. The judge then does not compare the task's expected outputs.

## Writing the interactor

The interactor is C++ with testlib.h:

1. Start with `registerInteraction(argc, argv)`.
2. Read the testcase from `inf`.
3. Read the submission from `ouf`.
4. Write to the submission on `cout`.

End every write to the submission with a newline and a flush. Otherwise, the two programs wait for each other.

The example is a complete guessing game. The submission may ask `? x` at most twenty times, and the interactor answers `<`, `>` or `=`. Then the submission answers `! x`.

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

The answer is not a question, so the interactor checks the limit only when a twenty-first `?` arrives. What the submission sends is never a reason for `_fail`. That result means that the problem itself is broken, and it gives a Judge Error. Use `_wa` or `_pe` instead.

A correct submission uses a binary search and sends its final answer:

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

**C++:** `std::endl` writes a newline and flushes. `std::cout << '\n' << std::flush` or `fflush(stdout)` does the same. A `'\n'` alone is not enough when stdout is a pipe. A read from `std::cin` flushes `std::cout` only while the two are tied, so a program that untied them must flush itself. This is the usual reason why an otherwise correct interactive solution exceeds the time limit.

**Python:** Use `print(..., flush=True)` or `sys.stdout.flush()` after every prompt. Without it, the text stays in the interpreter's buffer until the program ends, which is too late.

**Java:** `System.out` needs no flush. A `PrintWriter` or `BufferedWriter` around it does. Call `flush()` after every prompt.

**The interactor:** Every message to the submission must flush. testlib's `cout << ... << std::endl` does so.

## Limits

**The submission** keeps the problem's time limit and memory limit. The output limit does not apply, because the output goes through a pipe to the interactor and not to a file. The wall limit is twice the time limit plus one second.

**The interactor** runs with `checker_time_ms` of CPU and `checker_memory_kb`. Its wall limit is one second longer than the submission's. Its output has the same limit as a checker's. It may use the build syscall policy but never leave its jail.

**Partial credit** comes from testlib's `quitp`. The interactor's message and fraction travel back as the testcase's score, exactly as a checker's would.

## Failure modes

**The interactor fails to compile.** The whole submission is a Judge Error that names the checker compile failure, as with a bad checker.

**The interactor blocks and does not read.** The submission's wall limit ends it first. The verdict is Time Limit Exceeded for the submission, not a Judge Error.

**The interactor quits while the submission writes.** The write fails, or the submission receives SIGPIPE. The interactor's verdict applies, and a wrong answer does not become a Runtime Error.

**The submission exits before it reads a reply.** The interactor runs with SIGPIPE ignored, so its write fails and it continues. Its next read meets end-of-file, and it still gives a verdict.

**The submission crashes before it asks anything.** The interactor reads end-of-file and reports `unexpected eof`. The verdict is Runtime Error.
