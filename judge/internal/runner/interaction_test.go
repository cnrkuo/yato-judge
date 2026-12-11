package runner

import (
	"syscall"
	"testing"

	"github.com/cnrkuo/yato-judge/judge/internal/checker"
	"github.com/cnrkuo/yato-judge/judge/internal/judge"
	"github.com/cnrkuo/yato-judge/judge/internal/sandbox"
)

// TestInteractorOutcome names how each way an interactor's run can end reaches
// the judge, the sandbox reasons included.
func TestInteractorOutcome(t *testing.T) {
	tests := []struct {
		name string
		run  sandbox.Result
		want checker.Outcome
	}{
		{
			name: "a normal exit is read from stderr", run: sandbox.Result{Status: sandbox.Exited},
			want: checker.Outcome{Verdict: judge.Accepted, Score: 1},
		},
		{
			name: "an unexpected eof is a wrong answer", run: sandbox.Result{Status: sandbox.Exited, ExitCode: 8},
			want: checker.Outcome{Verdict: judge.WrongAnswer},
		},
		{
			name: "a sandbox error is a judge error naming it", run: sandbox.Result{Status: sandbox.InternalError, Error: "no jail"},
			want: checker.Outcome{Verdict: judge.JudgeError, Message: "Sandbox error while interacting: no jail"},
		},
		{
			name: "its time limit is a judge error", run: sandbox.Result{Status: sandbox.TimeLimit},
			want: checker.Outcome{Verdict: judge.JudgeError, Message: "The interactor ran out of time"},
		},
		{
			name: "its memory limit is a judge error", run: sandbox.Result{Status: sandbox.MemoryLimit},
			want: checker.Outcome{Verdict: judge.JudgeError, Message: "The interactor ran out of memory"},
		},
		{
			name: "its output limit is a judge error", run: sandbox.Result{Status: sandbox.OutputLimit},
			want: checker.Outcome{Verdict: judge.JudgeError, Message: "The interactor wrote too much output"},
		},
		{
			name: "a forbidden call is a judge error", run: sandbox.Result{Status: sandbox.Restricted},
			want: checker.Outcome{Verdict: judge.JudgeError, Message: "The interactor used a forbidden system call"},
		},
		{
			name: "a signal names it", run: sandbox.Result{Status: sandbox.Signaled, Signal: syscall.SIGKILL},
			want: checker.Outcome{Verdict: judge.JudgeError, Message: "The interactor was killed by signal 9 (Killed)"},
		},
		{
			name: "an unknown end is a judge error", run: sandbox.Result{Status: sandbox.Status(-1)},
			want: checker.Outcome{Verdict: judge.JudgeError, Message: "The interactor did not finish"},
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := interactorOutcome(test.run, ""); got != test.want {
				t.Errorf("interactorOutcome = %+v, want %+v", got, test.want)
			}
		})
	}
}

// TestCombine covers every rule of the interactive verdict, in order, with the
// cases the plan calls out: a forgotten flush, a rejected answer while the
// program still writes, and a crash before the interactor reads anything.
func TestCombine(t *testing.T) {
	normal := sandbox.Result{Status: sandbox.Exited}
	timedOut := sandbox.Result{Status: sandbox.TimeLimit}
	outOfMemory := sandbox.Result{Status: sandbox.MemoryLimit}
	segv := sandbox.Result{Status: sandbox.Signaled, Signal: syscall.SIGSEGV}
	sigpipe := sandbox.Result{Status: sandbox.Signaled, Signal: syscall.SIGPIPE}
	brokenPipe := sandbox.Result{Status: sandbox.Exited, ExitCode: 1}
	eof := sandbox.Result{Status: sandbox.Exited, ExitCode: 8}
	failed := sandbox.Result{Status: sandbox.Exited, ExitCode: 3}
	killed := sandbox.Result{Status: sandbox.Signaled, Signal: syscall.SIGKILL}

	tests := []struct {
		name       string
		program    sandbox.Result
		programEnd judge.Verdict
		interactor sandbox.Result
		outcome    checker.Outcome
		want       checker.Outcome
	}{
		{
			name: "an interactor that gives up is a judge error", program: normal, programEnd: judge.Accepted,
			interactor: failed, outcome: checker.Interpret(3, "FAIL bad input"),
			want: checker.Outcome{Verdict: judge.JudgeError, Message: "The checker failed: bad input"},
		},
		{
			name: "an interactor killed by a signal is a judge error", program: normal, programEnd: judge.Accepted,
			interactor: killed, outcome: checker.Outcome{Verdict: judge.JudgeError, Message: "The interactor was killed by signal 9 (Killed)"},
			want: checker.Outcome{Verdict: judge.JudgeError, Message: "The interactor was killed by signal 9 (Killed)"},
		},
		{
			name: "a program out of time is a time limit even when the interactor saw the eof", program: timedOut,
			programEnd: judge.TimeLimitExceeded, interactor: eof, outcome: checker.Interpret(8, "unexpected eof"),
			want: checker.Outcome{Verdict: judge.TimeLimitExceeded},
		},
		{
			name: "a program out of memory is a memory limit", program: outOfMemory, programEnd: judge.MemoryLimitExceeded,
			interactor: eof, outcome: checker.Interpret(8, "unexpected eof"),
			want: checker.Outcome{Verdict: judge.MemoryLimitExceeded},
		},
		{
			name: "a crash the interactor saw as eof is a runtime error", program: segv, programEnd: judge.RuntimeError,
			interactor: eof, outcome: checker.Interpret(8, "unexpected eof"),
			want: checker.Outcome{Verdict: judge.RuntimeError, Message: "Killed by signal 11 (Segmentation fault)"},
		},
		{
			name: "a crash the interactor accepted is a runtime error: the crash came first", program: segv,
			programEnd: judge.RuntimeError, interactor: normal, outcome: checker.Interpret(0, "ok"),
			want: checker.Outcome{Verdict: judge.RuntimeError, Message: "Killed by signal 11 (Segmentation fault)"},
		},
		{
			name: "a rejected answer that kills the program by SIGPIPE is a wrong answer", program: sigpipe,
			programEnd: judge.RuntimeError, interactor: brokenPipe,
			outcome: checker.Interpret(1, "wrong answer 2 + 2 is not 5"),
			want:    checker.Outcome{Verdict: judge.WrongAnswer, Message: "2 + 2 is not 5"},
		},
		{
			name: "a broken pipe write that fails the program is a wrong answer", program: brokenPipe,
			programEnd: judge.RuntimeError, interactor: brokenPipe,
			outcome: checker.Interpret(1, "wrong answer 2 + 2 is not 5"),
			want:    checker.Outcome{Verdict: judge.WrongAnswer, Message: "2 + 2 is not 5"},
		},
		{
			name: "partial points from the interactor are a wrong answer with their score", program: normal,
			programEnd: judge.Accepted, interactor: sandbox.Result{Status: sandbox.Exited, ExitCode: 7},
			outcome: checker.Interpret(7, "points 0.5 half of the answer"),
			want:    checker.Outcome{Verdict: judge.WrongAnswer, Score: 0.5, Message: "half of the answer"},
		},
		{
			name: "an accepted interaction is accepted with full score", program: normal, programEnd: judge.Accepted,
			interactor: normal, outcome: checker.Interpret(0, "ok"),
			want: checker.Outcome{Verdict: judge.Accepted, Score: 1},
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := combine(test.program, test.programEnd, test.interactor, test.outcome); got != test.want {
				t.Errorf("combine = %+v, want %+v", got, test.want)
			}
		})
	}
}
