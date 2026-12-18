package worker

import (
	"context"
	"errors"
	"io"
	"os"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/cnrkuo/yato-judge/judge/internal/judge"
)

func TestMain(m *testing.M) {
	judge.LogOutput = io.Discard
	os.Exit(m.Run())
}

// answer is the fake API's reply to one fetch.
type answer func() (*judge.Task, error)

func hands(task judge.Task) answer        { return func() (*judge.Task, error) { return &task, nil } }
func nothingQueued() (*judge.Task, error) { return nil, nil }
func fails() (*judge.Task, error)         { return nil, errors.New("connection refused") }
func task(id, testcases int) judge.Task {
	t := judge.Task{SubmissionID: id, Language: "cpp"}
	for ordinal := range testcases {
		t.Testcases = append(t.Testcases, judge.Testcase{ID: 100 + ordinal, Ordinal: ordinal})
	}
	return t
}

type announcement struct{ submission, ordinal, total int }

// scriptedAPI answers fetches from a script. Past its end it acts as a stop
// would: it cancels the loop's context and the held fetch fails.
type scriptedAPI struct {
	stop              context.CancelFunc
	answers           []answer
	fetched           [][]string
	fetchedFeatures   [][]string
	fetchedToolchains [][]judge.Toolchain
	announced         []announcement
	reported          []judge.Report
	progressError     error
	// reportErrors are returned by the next report calls, one each.
	reportErrors []error
	// reportContextAlive records, per report, whether its context was still live.
	reportContextAlive []bool
}

func (a *scriptedAPI) Fetch(ctx context.Context, languages, features []string, toolchains []judge.Toolchain) (*judge.Task, error) {
	a.fetched = append(a.fetched, languages)
	a.fetchedFeatures = append(a.fetchedFeatures, features)
	a.fetchedToolchains = append(a.fetchedToolchains, toolchains)
	if len(a.fetched) > len(a.answers) {
		a.stop()
		return nil, ctx.Err()
	}
	return a.answers[len(a.fetched)-1]()
}

func (a *scriptedAPI) Progress(_ context.Context, submission, ordinal, total int, _ judge.TestResult) error {
	a.announced = append(a.announced, announcement{submission, ordinal, total})
	return a.progressError
}

func (a *scriptedAPI) Report(ctx context.Context, report judge.Report) error {
	a.reportContextAlive = append(a.reportContextAlive, ctx.Err() == nil)
	if len(a.reportErrors) > 0 {
		err := a.reportErrors[0]
		a.reportErrors = a.reportErrors[1:]
		return err
	}
	a.reported = append(a.reported, report)
	return nil
}

// fakeRunner accepts every testcase, announcing each, unless told otherwise.
type fakeRunner struct {
	judge  func(judge.Task, func(judge.Testcase, judge.TestResult)) (judge.Report, error)
	broken map[string]bool
}

func (r *fakeRunner) Judge(task judge.Task, progress func(judge.Testcase, judge.TestResult)) (judge.Report, error) {
	if r.judge != nil {
		return r.judge(task, progress)
	}
	report := judge.Report{SubmissionID: task.SubmissionID}
	for _, testcase := range task.Testcases {
		result := judge.TestResult{TestcaseID: testcase.ID, Verdict: judge.Accepted}
		progress(testcase, result)
		report.Results = append(report.Results, result)
	}
	return report, nil
}

func (r *fakeRunner) CheckToolchain(language string) error {
	if r.broken[language] {
		return errors.New("g++: not found\nsecond line")
	}
	return nil
}

// fakeClock moves only when told to, and records the waits asked of it.
type fakeClock struct {
	now   time.Time
	waits []time.Duration
}

func (c *fakeClock) Now() time.Time                           { return c.now }
func (c *fakeClock) Sleep(_ context.Context, d time.Duration) { c.waits = append(c.waits, d) }

// bench is a work loop over the fake API, runner and clock.
type bench struct {
	ctx     context.Context
	api     *scriptedAPI
	runner  *fakeRunner
	clock   *fakeClock
	options Options
}

func newBench(t *testing.T, answers ...answer) *bench {
	ctx, stop := context.WithCancel(context.Background())
	t.Cleanup(stop)
	return &bench{
		ctx:     ctx,
		api:     &scriptedAPI{stop: stop, answers: answers},
		runner:  &fakeRunner{},
		clock:   &fakeClock{},
		options: Options{Languages: []string{"cpp", "py3"}, PollInterval: time.Second, RetryDelay: 3 * time.Second},
	}
}

func (b *bench) run() int { return Work(b.ctx, b.api, b.runner, b.options, b.clock) }

func TestWork_FetchedTask_IsReportedAsTheRunnerJudgedIt(t *testing.T) {
	b := newBench(t, hands(task(41, 2)))
	b.run()
	if len(b.api.reported) != 1 || len(b.api.reported[0].Results) != 2 {
		t.Errorf("reported %+v, want one report with 2 results", b.api.reported)
	}
}

func TestWork_Fetch_AsksForLanguagesFeaturesAndToolchains(t *testing.T) {
	b := newBench(t)
	b.options.Languages = []string{"py3"}
	b.options.Toolchains = []judge.Toolchain{{Name: "CPython", Version: "3.14.11", Standard: "Python 3.14"}}
	b.run()
	if !slices.Equal(b.api.fetched[0], []string{"py3"}) {
		t.Errorf("fetched %v, want [py3]", b.api.fetched[0])
	}
	if !slices.Equal(b.api.fetchedFeatures[0], []string{"interactive"}) {
		t.Errorf("fetched features %v, want [interactive]", b.api.fetchedFeatures[0])
	}
	if !slices.Equal(b.api.fetchedToolchains[0], b.options.Toolchains) {
		t.Errorf("fetched toolchains %v, want %v", b.api.fetchedToolchains[0], b.options.Toolchains)
	}
}

func TestWork_FinishedTestcase_IsAnnouncedWithItsOrdinalAndTheTotal(t *testing.T) {
	b := newBench(t, hands(task(41, 2)))
	b.run()
	if want := []announcement{{41, 0, 2}, {41, 1, 2}}; !slices.Equal(b.api.announced, want) {
		t.Errorf("announced %v, want %v", b.api.announced, want)
	}
}

func TestWork_FailedAnnouncement_StopsTheRestOfThatRunsAnnouncements(t *testing.T) {
	b := newBench(t, hands(task(41, 3)))
	b.api.progressError = errors.New("404 Not Found")
	b.run()
	if len(b.api.announced) != 1 {
		t.Errorf("%d announcements tried, want 1", len(b.api.announced))
	}
}

func TestWork_RunnerError_IsReportedAsAJudgeErrorWithTheReason(t *testing.T) {
	b := newBench(t, hands(task(41, 1)))
	b.runner.judge = func(judge.Task, func(judge.Testcase, judge.TestResult)) (judge.Report, error) {
		return judge.Report{}, errors.New("testdata download failed")
	}
	b.run()
	if len(b.api.reported) != 1 {
		t.Fatalf("reported %+v", b.api.reported)
	}
	got := b.api.reported[0]
	if got.SubmissionID != 41 || got.Verdict == nil || *got.Verdict != judge.JudgeError || got.CompileMessage != "testdata download failed" {
		t.Errorf("reported %+v", got)
	}
}

func TestWork_APIThatAnsweredAtOnce_IsAskedAgainAfterTheRestOfThePollInterval(t *testing.T) {
	b := newBench(t)
	b.api.answers = []answer{func() (*judge.Task, error) {
		b.clock.now = b.clock.now.Add(300 * time.Millisecond)
		return nil, nil
	}}
	b.run()
	if want := []time.Duration{700 * time.Millisecond}; !slices.Equal(b.clock.waits, want) {
		t.Errorf("waits %v, want %v", b.clock.waits, want)
	}
}

func TestWork_LongPollThatCameBackEmpty_IsFollowedByAnotherWithoutWaiting(t *testing.T) {
	b := newBench(t)
	b.api.answers = []answer{func() (*judge.Task, error) {
		b.clock.now = b.clock.now.Add(25 * time.Second)
		return nil, nil
	}}
	b.run()
	if len(b.clock.waits) != 1 || b.clock.waits[0] > 0 {
		t.Errorf("waits %v, want one that is not positive", b.clock.waits)
	}
}

func TestWork_APIFailure_IsFollowedByTheRetryDelayAndAnotherTry(t *testing.T) {
	b := newBench(t, fails, hands(task(41, 1)))
	b.run()
	if !slices.Equal(b.clock.waits, []time.Duration{3 * time.Second}) || len(b.api.reported) != 1 {
		t.Errorf("waits %v, %d reports; want [3s] and 1", b.clock.waits, len(b.api.reported))
	}
}

func TestWork_FailedReport_DoesNotStopTheNextSubmission(t *testing.T) {
	b := newBench(t, hands(task(41, 1)), hands(task(42, 1)))
	b.api.reportErrors = []error{errors.New("502 Bad Gateway")}
	b.run()
	if len(b.api.reported) != 1 || b.api.reported[0].SubmissionID != 42 {
		t.Errorf("reported %+v, want submission 42 only", b.api.reported)
	}
}

func TestWork_StopDuringAFetch_EndsAtOnceAndSuccessfully(t *testing.T) {
	b := newBench(t)
	status := b.run()
	if status != 0 || len(b.clock.waits) != 0 {
		t.Errorf("status %d after waits %v; want 0 and no wait", status, b.clock.waits)
	}
}

func TestWork_StopAskedBeforeStarting_FetchesNothing(t *testing.T) {
	b := newBench(t)
	b.api.stop()
	b.run()
	if len(b.api.fetched) != 0 {
		t.Errorf("fetched %d times", len(b.api.fetched))
	}
}

func TestWork_StopWhileJudging_StillReportsTheSubmission(t *testing.T) {
	b := newBench(t, hands(task(41, 1)))
	b.runner.judge = func(task judge.Task, _ func(judge.Testcase, judge.TestResult)) (judge.Report, error) {
		b.api.stop() // SIGTERM arrives mid-run
		return judge.Report{SubmissionID: task.SubmissionID}, nil
	}
	b.run()
	if !slices.Equal(b.api.reportContextAlive, []bool{true}) || len(b.api.fetched) != 1 {
		t.Errorf("report contexts alive %v after %d fetches; want [true] after 1", b.api.reportContextAlive, len(b.api.fetched))
	}
}

func TestWork_StopWhileJudgingThenAFailedReport_IsLogged(t *testing.T) {
	b := newBench(t, hands(task(41, 1)))
	b.runner.judge = func(task judge.Task, _ func(judge.Testcase, judge.TestResult)) (judge.Report, error) {
		b.api.stop() // SIGTERM arrives mid-run
		return judge.Report{SubmissionID: task.SubmissionID}, nil
	}
	b.api.reportErrors = []error{errors.New("502 Bad Gateway")}
	var log strings.Builder
	judge.LogOutput = &log
	t.Cleanup(func() { judge.LogOutput = io.Discard })
	b.run()
	if !strings.Contains(log.String(), "502 Bad Gateway") {
		t.Errorf("log:\n%s", log.String())
	}
}

func TestWork_Once_JudgesOneSubmissionAndReturns(t *testing.T) {
	b := newBench(t, hands(task(41, 1)), hands(task(42, 1)))
	b.options.Once = true
	b.run()
	if len(b.api.fetched) != 1 {
		t.Errorf("fetched %d times, want 1", len(b.api.fetched))
	}
}

func TestWork_OnceWithNothingQueued_ReturnsSuccessfully(t *testing.T) {
	b := newBench(t, nothingQueued, hands(task(42, 1)))
	b.options.Once = true
	status := b.run()
	if status != 0 || len(b.api.fetched) != 1 {
		t.Errorf("status %d after %d fetches, want 0 after 1", status, len(b.api.fetched))
	}
}

func TestWork_OnceWhenTheAPIFails_Fails(t *testing.T) {
	b := newBench(t, fails)
	b.options.Once = true
	if status := b.run(); status != 1 {
		t.Errorf("status %d, want 1", status)
	}
}

func TestWorkingLanguages_KeepsThoseWhoseToolchainWorksInTheirOrder(t *testing.T) {
	runner := &fakeRunner{broken: map[string]bool{"kotlin": true}}
	if got := WorkingLanguages([]string{"cpp", "kotlin", "py3"}, runner); !slices.Equal(got, []string{"cpp", "py3"}) {
		t.Errorf("got %v, want [cpp py3]", got)
	}
}

func TestRealClockSleep_StopWhileWaiting_ReturnsAtOnce(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	time.AfterFunc(10*time.Millisecond, cancel)
	started := time.Now()
	RealClock{}.Sleep(ctx, time.Hour)
	if waited := time.Since(started); waited > 5*time.Second {
		t.Errorf("slept %v after the stop", waited)
	}
}

func TestRealClockSleep_NothingLeftToWait_ReturnsAtOnce(t *testing.T) {
	started := time.Now()
	RealClock{}.Sleep(context.Background(), -time.Hour)
	if waited := time.Since(started); waited > 500*time.Millisecond {
		t.Errorf("slept %v", waited)
	}
}

func TestRealClockSleep_WaitsTheTimeAsked(t *testing.T) {
	started := time.Now()
	RealClock{}.Sleep(context.Background(), 50*time.Millisecond)
	if waited := time.Since(started); waited < 50*time.Millisecond {
		t.Errorf("slept only %v", waited)
	}
}

// logged runs the loop and returns what it logged.
func (b *bench) logged() string {
	var log strings.Builder
	judge.LogOutput = &log
	defer func() { judge.LogOutput = io.Discard }()
	b.run()
	return log.String()
}

// judges makes the runner answer every task with report, under its submission.
func (b *bench) judges(report judge.Report) {
	b.runner.judge = func(task judge.Task, _ func(judge.Testcase, judge.TestResult)) (judge.Report, error) {
		report.SubmissionID = task.SubmissionID
		return report, nil
	}
}

func results(verdicts ...judge.Verdict) judge.Report {
	var report judge.Report
	for _, verdict := range verdicts {
		report.Results = append(report.Results, judge.TestResult{Verdict: verdict})
	}
	return report
}

// ending is what a submission's finished line says, apart from the time.
type ending struct{ level, verdict, reason string }

var finishedLine = regexp.MustCompile(`\[(\w+)\] submission (\d+): (.+) in [\d.]+s(?:: (.*))?\n`)

func endingOf(t *testing.T, log string, submission int) ending {
	t.Helper()
	for _, match := range finishedLine.FindAllStringSubmatch(log, -1) {
		if match[2] == strconv.Itoa(submission) {
			return ending{match[1], match[3], match[4]}
		}
	}
	t.Fatalf("submission %d has no finished line:\n%s", submission, log)
	return ending{}
}

func TestWork_JudgedSubmission_IsLoggedWithItsVerdictAndTime(t *testing.T) {
	b := newBench(t, hands(task(41, 1)))
	b.runner.judge = func(judge.Task, func(judge.Testcase, judge.TestResult)) (judge.Report, error) {
		b.clock.now = b.clock.now.Add(4800 * time.Millisecond)
		report := results(judge.Accepted)
		report.SubmissionID = 41
		return report, nil
	}
	if log := b.logged(); !strings.Contains(log, "[INFO] submission 41: Accepted in 4.8s\n") {
		t.Errorf("log:\n%s", log)
	}
}

func TestWork_MixedResults_AreLoggedAsTheHighestVerdict(t *testing.T) {
	b := newBench(t, hands(task(41, 3)))
	b.judges(results(judge.WrongAnswer, judge.TimeLimitExceeded, judge.Accepted))
	if got := endingOf(t, b.logged(), 41).verdict; got != "Time Limit Exceeded" {
		t.Errorf("verdict %q", got)
	}
}

func TestWork_RunnerError_IsLoggedAsAJudgeErrorWithTheReason(t *testing.T) {
	b := newBench(t, hands(task(41, 1)))
	b.runner.judge = func(judge.Task, func(judge.Testcase, judge.TestResult)) (judge.Report, error) {
		return judge.Report{}, errors.New("testdata download failed")
	}
	want := ending{"ERROR", "Judge Error", "testdata download failed"}
	if got := endingOf(t, b.logged(), 41); got != want {
		t.Errorf("got %+v, want %+v", got, want)
	}
}

func TestWork_TestcaseJudgeError_IsLoggedWithThatTestcasesReason(t *testing.T) {
	b := newBench(t, hands(task(41, 2)))
	report := results(judge.Accepted, judge.JudgeError)
	report.Results[1].Message = "Sandbox error: a\nb"
	b.judges(report)
	if got := endingOf(t, b.logged(), 41).reason; got != "Sandbox error: a b" {
		t.Errorf("reason %q", got)
	}
}

func TestWork_JudgeErrorWithoutAReason_EndsAtTheTime(t *testing.T) {
	b := newBench(t, hands(task(41, 1)))
	b.judges(results(judge.JudgeError))
	if log := b.logged(); !strings.Contains(log, "Judge Error in 0.0s\n") {
		t.Errorf("log:\n%s", log)
	}
}

func TestWork_LongJudgeErrorReason_IsCutBetweenCharacters(t *testing.T) {
	b := newBench(t, hands(task(41, 1)))
	// After one byte, two-byte characters straddle any even limit.
	b.judges(judge.Failed(41, judge.JudgeError, "x"+strings.Repeat("é", 1000)))
	want := "x" + strings.Repeat("é", 149) + "…"
	if got := endingOf(t, b.logged(), 41).reason; got != want {
		t.Errorf("reason of %d bytes: %q", len(got), got)
	}
}

func TestWork_JudgeErrorReasonWithBadBytes_IsLoggedAsValidText(t *testing.T) {
	b := newBench(t, hands(task(41, 1)))
	b.judges(judge.Failed(41, judge.JudgeError, "bad\xffbyte"))
	if got := endingOf(t, b.logged(), 41).reason; got != "bad\uFFFDbyte" {
		t.Errorf("reason %q", got)
	}
}

func TestWork_OtherVerdicts_LogNoMessage(t *testing.T) {
	for name, report := range map[string]judge.Report{
		"compiler output": judge.Failed(41, judge.CompileError, "secret"),
		"checker message": {Results: []judge.TestResult{{Verdict: judge.WrongAnswer, Message: "secret"}}},
	} {
		t.Run(name, func(t *testing.T) {
			b := newBench(t, hands(task(41, 1)))
			b.judges(report)
			if got := endingOf(t, b.logged(), 41).reason; got != "" {
				t.Errorf("reason %q", got)
			}
		})
	}
}

func TestWork_ReportWithoutResults_IsLoggedAsAJudgeError(t *testing.T) {
	b := newBench(t, hands(task(41, 0)))
	b.judges(judge.Report{})
	want := ending{"ERROR", "Judge Error", "no testcases"}
	if got := endingOf(t, b.logged(), 41); got != want {
		t.Errorf("got %+v, want %+v", got, want)
	}
}

func TestWork_FailedReport_IsLoggedWithItsSubmission(t *testing.T) {
	b := newBench(t, hands(task(41, 1)))
	b.api.reportErrors = []error{errors.New("502 Bad Gateway")}
	if log := b.logged(); !strings.Contains(log, "submission 41: report not sent: 502 Bad Gateway") {
		t.Errorf("log:\n%s", log)
	}
}

func TestWork_FailedReport_StillLeavesTheVerdictInTheLog(t *testing.T) {
	b := newBench(t, hands(task(41, 1)))
	b.api.reportErrors = []error{errors.New("502 Bad Gateway")}
	if got := endingOf(t, b.logged(), 41).verdict; got != "Accepted" {
		t.Errorf("verdict %q", got)
	}
}
