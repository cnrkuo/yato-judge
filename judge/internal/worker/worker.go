// Package worker is the judge's work loop: fetch a submission, judge it,
// report it, until asked to stop.
package worker

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/cnrkuo/yato-judge/judge/internal/judge"
)

// API is the part of the API the loop uses; api.Client in production.
type API interface {
	Fetch(ctx context.Context, languages, features []string, toolchains []judge.Toolchain) (*judge.Task, error)
	Progress(ctx context.Context, submissionID, ordinal, total int, result judge.TestResult) error
	Report(ctx context.Context, report judge.Report) error
}

// Runner judges tasks; runner.Runner in production.
type Runner interface {
	// Judge never fails for problems with the submission: those become
	// verdicts. An error is infrastructure trouble, such as testdata that cannot be downloaded.
	Judge(task judge.Task, progress func(judge.Testcase, judge.TestResult)) (judge.Report, error)
	// CheckToolchain says why the toolchain of language does not work, or returns nil.
	CheckToolchain(language string) error
}

// Clock is how the loop tells and lets time pass.
type Clock interface {
	Now() time.Time
	// Sleep waits d, or less when ctx ends; not at all when d is not positive.
	Sleep(ctx context.Context, d time.Duration)
}

// Options tune the loop.
type Options struct {
	// Languages to ask the API for: those with a working toolchain.
	Languages []string
	// Toolchains are the detected default tool versions, sent on every fetch.
	Toolchains []judge.Toolchain
	// PollInterval is the least time between two fetches that come back empty.
	PollInterval time.Duration
	// RetryDelay is the wait after the API failed, before asking again.
	RetryDelay time.Duration
	// Once judges at most one submission, then returns.
	Once bool
}

// callTimeout bounds a progress or report call, which a stop does not cut short.
const callTimeout = 60 * time.Second

// Work fetches submissions from api, judges each with runner and reports the
// results until ctx ends (a stop), or after at most one submission with
// options.Once. A stop cuts a held fetch short; a submission being judged is
// still finished and reported. It returns the process's exit status: 1 when a
// single run (Once) could not reach the API, otherwise 0.
func Work(ctx context.Context, api API, runner Runner, options Options, clock Clock) int {
	for ctx.Err() == nil {
		err := step(ctx, api, runner, options, clock)
		switch {
		case errors.Is(err, errDone):
			judge.Log("INFO", "stopped")
			return 0
		case errors.Is(err, context.Canceled) && ctx.Err() != nil:
			// A fetch cut short by SIGTERM/SIGINT: stopping, not a failure.
			// Anything else (a report that failed while stopping) is logged.
		case err != nil:
			judge.Log("ERROR", "%v", err)
			if options.Once {
				return 1
			}
			clock.Sleep(ctx, options.RetryDelay)
		}
	}
	judge.Log("INFO", "stopped")
	return 0
}

// errDone ends the loop after a single run.
var errDone = errors.New("done")

// step fetches and judges at most one submission.
func step(ctx context.Context, api API, runner Runner, options Options, clock Clock) error {
	asked := clock.Now()
	task, err := api.Fetch(ctx, options.Languages, []string{"interactive"}, options.Toolchains)
	if err != nil {
		return err
	}
	if task == nil {
		if options.Once {
			return errDone
		}
		// A long poll has already waited. An API that answered at once (an
		// older one, or one shutting down) is asked again only after the
		// poll interval.
		clock.Sleep(ctx, options.PollInterval-clock.Now().Sub(asked))
		return nil
	}
	judge.Log("INFO", "submission %d (%s, %d testcases)", task.SubmissionID, task.Language, len(task.Testcases))
	// The submission is finished and reported even when a stop comes meanwhile.
	calls := context.WithoutCancel(ctx)
	received := clock.Now()
	report := judgeTask(calls, api, runner, *task)
	// Before reporting, so that a report that fails still leaves the verdict.
	logOutcome(report, clock.Now().Sub(received))
	reportCtx, cancel := context.WithTimeout(calls, callTimeout)
	defer cancel()
	if err := api.Report(reportCtx, report); err != nil {
		return fmt.Errorf("submission %d: report not sent: %w", task.SubmissionID, err)
	}
	if options.Once {
		return errDone
	}
	return nil
}

// reasonLimit is the most bytes of a Judge Error's reason that are logged.
const reasonLimit = 300

// logOutcome says how a submission ended. Only a Judge Error comes with its
// reason: other messages (compiler output, a checker's) can quote the submission.
func logOutcome(report judge.Report, took time.Duration) {
	verdict, reason := outcome(report)
	if verdict != judge.JudgeError {
		judge.Log("INFO", "submission %d: %s in %.1fs", report.SubmissionID, verdict, took.Seconds())
		return
	}
	reason = oneLine(reason)
	if reason != "" {
		reason = ": " + reason
	}
	judge.Log("ERROR", "submission %d: %s in %.1fs%s", report.SubmissionID, verdict, took.Seconds(), reason)
}

// outcome is the verdict the API will give report (overallVerdict: the
// highest code of any testcase) and the message that explains it.
func outcome(report judge.Report) (judge.Verdict, string) {
	if report.Verdict != nil {
		return *report.Verdict, report.CompileMessage
	}
	if len(report.Results) == 0 {
		return judge.JudgeError, "no testcases"
	}
	verdict, message := judge.Accepted, ""
	for _, result := range report.Results {
		if result.Verdict > verdict {
			verdict, message = result.Verdict, result.Message
		}
	}
	return verdict, message
}

// oneLine joins text into one line of at most reasonLimit bytes and an ellipsis.
func oneLine(text string) string {
	line := strings.ToValidUTF8(strings.Join(strings.Fields(text), " "), "\uFFFD")
	if len(line) <= reasonLimit {
		return line
	}
	// Drop the rune the cut may have split.
	return strings.ToValidUTF8(line[:reasonLimit], "") + "…"
}

// judgeTask judges task, announcing each testcase; it never fails.
func judgeTask(ctx context.Context, api API, runner Runner, task judge.Task) judge.Report {
	// Live progress is a courtesy to whoever watches the submission: after
	// the first failure (an older API, a network blip) the rest of this run
	// goes unannounced rather than slowed down.
	announce := true
	total := len(task.Testcases)
	report, err := runner.Judge(task, func(testcase judge.Testcase, result judge.TestResult) {
		if !announce {
			return
		}
		progressCtx, cancel := context.WithTimeout(ctx, callTimeout)
		defer cancel()
		if err := api.Progress(progressCtx, task.SubmissionID, testcase.Ordinal, total, result); err != nil {
			announce = false
			judge.Log("WARN", "progress not reported: %v", err)
		}
	})
	if err != nil {
		// Infrastructure trouble (e.g. testdata download): tell the API, so the
		// submission is not left hanging until the claim times out.
		return judge.Failed(task.SubmissionID, judge.JudgeError, err.Error())
	}
	return report
}

// WorkingLanguages returns the languages whose toolchain works, in their
// order; the others are logged with the first line of the reason. Only
// working languages are announced to the API, so a machine without, say,
// libc++ is never handed Clang submissions to fail as compile errors.
func WorkingLanguages(languages []string, runner Runner) []string {
	var working []string
	for _, language := range languages {
		err := runner.CheckToolchain(language)
		if err == nil {
			working = append(working, language)
			continue
		}
		reason, _, _ := strings.Cut(err.Error(), "\n")
		judge.Log("WARN", "language %s disabled: %s", language, reason)
	}
	return working
}

// RealClock is the wall clock.
type RealClock struct{}

// Now returns the current time.
func (RealClock) Now() time.Time { return time.Now() }

// Sleep waits d, or less when ctx ends.
func (RealClock) Sleep(ctx context.Context, d time.Duration) {
	if d <= 0 {
		return
	}
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-timer.C:
	case <-ctx.Done():
	}
}
