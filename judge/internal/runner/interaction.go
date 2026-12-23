// Interaction: an interactive problem's interactor talks to the program
// through standard pipes, and its run decides the testcase's verdict.
package runner

import (
	"fmt"
	"os"
	"path/filepath"
	"sync"

	"github.com/cnrkuo/yato-judge/judge/internal/checker"
	"github.com/cnrkuo/yato-judge/judge/internal/config"
	"github.com/cnrkuo/yato-judge/judge/internal/judge"
	"github.com/cnrkuo/yato-judge/judge/internal/sandbox"
)

// interact runs one testcase as an interaction and returns its result.
//
// The program and the interactor run at the same time in separate jails,
// joined only by two pipes: the program reads what the interactor writes, and
// the interactor reads what the program writes. The interactor is run as
// `./interactor input /tmp/tout answer`, with the testcase's input and
// expected output in its box; testlib reads the program's output from stdin
// and writes to the program on stdout, and /tmp/tout is discarded.
func (r *Runner) interact(
	task judge.Task,
	spec config.LanguageSpec,
	root, interactorBox string,
	testcase judge.Testcase,
	inputPath, answerPath string,
) judge.TestResult {
	fail := func(message string) judge.TestResult {
		return judge.TestResult{TestcaseID: testcase.ID, Verdict: judge.JudgeError, Message: message}
	}
	logPath := filepath.Join(root, "io", "interactor.log")
	for _, file := range [][2]string{{inputPath, "input"}, {answerPath, "answer"}} {
		if err := place(file[0], filepath.Join(interactorBox, file[1])); err != nil {
			return fail("Cannot hand the testcase to the interactor: " + err.Error())
		}
	}

	programIn, interactorOut, err := os.Pipe()
	if err != nil {
		return fail("Cannot make the interaction's pipes: " + err.Error())
	}
	interactorIn, programOut, err := os.Pipe()
	if err != nil {
		_ = programIn.Close()
		_ = interactorOut.Close()
		return fail("Cannot make the interaction's pipes: " + err.Error())
	}

	programRun := r.baseSpec(root)
	programRun.Argv, programRun.Env = spec.Run, programEnvironment(task.Language, task.MemoryLimitKb)
	programRun.StdinFile, programRun.StdoutFile = programIn, programOut
	programRun.ReadonlyCwd = true
	programRun.Limits.CPUMs = task.TimeLimitMs
	programRun.Limits.WallMs = task.TimeLimitMs*2 + 1000
	programRun.Limits.MemoryKb = task.MemoryLimitKb
	programRun.Limits.OutputKb = r.config.OutputLimitKb

	// The interactor gets the checker's jail and limits. Its wall limit is a
	// second past the program's, so a deadlock always ends with the program's
	// time limit, never the interactor's.
	interactorRun := sandbox.RunSpec{
		Argv: []string{"./interactor", "input", "/tmp/tout", "answer"}, Env: environment, Cwd: interactorBox,
		StdinFile: interactorIn, StdoutFile: interactorOut, Stderr: logPath,
		ReadonlyCwd: true, Syscalls: sandbox.Build,
		// The program may exit before it reads a reply. The interactor must
		// survive that write: it then reads end-of-file and gives its verdict.
		IgnoreSigpipe: true,
		Limits: sandbox.Limits{
			CPUMs: r.config.CheckerTimeMs, WallMs: programRun.Limits.WallMs + 1000, MemoryKb: r.config.CheckerMemoryKb,
			OutputKb: 1024, MaxProcesses: r.config.MaxProcesses, TmpKb: sandbox.DefaultLimits().TmpKb,
		},
	}

	var program, interactorResult sandbox.Result
	var runs sync.WaitGroup
	runs.Add(2)
	go func() {
		defer runs.Done()
		program = programResult(task.Language, r.sandbox.Run(programRun), task.MemoryLimitKb)
	}()
	go func() {
		defer runs.Done()
		interactorResult = r.sandbox.Run(interactorRun)
	}()
	runs.Wait()

	result := toResult(testcase, program, task.TimeLimitMs, func() checker.Outcome {
		return checker.Outcome{Verdict: judge.Accepted, Score: 1}
	})
	if program.Status == sandbox.InternalError {
		return result
	}
	outcome := interactorOutcome(interactorResult, logPath)
	verdict := combine(program, result.Verdict, interactorResult, outcome)
	result.Verdict, result.Score, result.Message = verdict.Verdict, verdict.Score, verdict.Message
	return result
}

// interactorOutcome reads the interactor's run as a checker outcome: testlib's
// exit status and stderr, or the sandbox's reason when it did not finish.
func interactorOutcome(run sandbox.Result, logPath string) checker.Outcome {
	fail := func(message string) checker.Outcome {
		return checker.Outcome{Verdict: judge.JudgeError, Message: message}
	}
	switch run.Status {
	case sandbox.Exited:
		return checker.Interpret(run.ExitCode, readOutput(logPath))
	case sandbox.InternalError:
		return fail("Sandbox error while interacting: " + run.Error)
	case sandbox.TimeLimit:
		return fail("The interactor ran out of time")
	case sandbox.MemoryLimit:
		return fail("The interactor ran out of memory")
	case sandbox.OutputLimit:
		return fail("The interactor wrote too much output")
	case sandbox.Restricted:
		return fail("The interactor used a forbidden system call")
	case sandbox.Signaled:
		return fail(fmt.Sprintf("The interactor was killed by signal %d (%s)", int(run.Signal), sandbox.SignalName(run.Signal)))
	default:
		return fail("The interactor did not finish")
	}
}

// combine applies the plan's verdict rule to one testcase's two runs.
// programEnd is the program's verdict as toResult would give it without a checker
// (judge.Accepted for a normal exit); outcome is checker.Interpret of the interactor's run.
// The first matching rule wins:
//
//  1. Judge Error when the interactor failed: FAIL, a signal, its own time or
//     memory limit, or any exit status that is a Judge Error.
//  2. The program's own verdict when it ran out of time or memory, wrote too
//     much output, or made a forbidden call.
//  3. Runtime Error when the program crashed and the interactor accepted or
//     reported an unexpected end of file: the crash came first.
//  4. Otherwise the interactor's outcome, partial score included.
func combine(program sandbox.Result, programEnd judge.Verdict, interactor sandbox.Result, outcome checker.Outcome) checker.Outcome {
	if outcome.Verdict == judge.JudgeError {
		return outcome
	}
	switch programEnd {
	case judge.JudgeError, judge.TimeLimitExceeded, judge.MemoryLimitExceeded, judge.OutputLimitExceeded, judge.RestrictedFunction:
		return checker.Outcome{Verdict: programEnd}
	}
	if programEnd == judge.RuntimeError &&
		(outcome.Verdict == judge.Accepted || (interactor.Status == sandbox.Exited && interactor.ExitCode == 8)) {
		return checker.Outcome{Verdict: judge.RuntimeError, Message: crashMessage(program)}
	}
	return outcome
}

// crashMessage says how a crashed program ended, as toResult does for a run
// without an interactor.
func crashMessage(program sandbox.Result) string {
	switch program.Status {
	case sandbox.Signaled:
		return fmt.Sprintf("Killed by signal %d (%s)", int(program.Signal), sandbox.SignalName(program.Signal))
	case sandbox.Exited:
		return fmt.Sprintf("Exited with code %d", program.ExitCode)
	default:
		return ""
	}
}
