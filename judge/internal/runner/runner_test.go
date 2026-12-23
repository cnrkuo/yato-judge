package runner_test

import (
	"context"
	"embed"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/cnrkuo/yato-judge/judge/internal/config"
	"github.com/cnrkuo/yato-judge/judge/internal/jailtest"
	"github.com/cnrkuo/yato-judge/judge/internal/judge"
	"github.com/cnrkuo/yato-judge/judge/internal/runner"
	"github.com/cnrkuo/yato-judge/judge/internal/sandbox"
)

func TestMain(m *testing.M) { os.Exit(jailtest.Main(m)) }

// fakeAPI serves testdata from memory and counts downloads.
type fakeAPI struct {
	files       map[string]string // "<testcase id>/<kind>" → content
	downloads   int
	submissions []int
}

func (a *fakeAPI) DownloadTestdata(_ context.Context, submissionID, testcaseID int, kind, _, destination string) error {
	a.downloads++
	a.submissions = append(a.submissions, submissionID)
	content, ok := a.files[fmt.Sprintf("%d/%s", testcaseID, kind)]
	if !ok {
		return errors.New("HTTP 404")
	}
	return os.WriteFile(destination, []byte(content), 0o600)
}

// bench is a runner over its own work and cache directories, with testdata
// already in the cache unless a test says otherwise.
type bench struct {
	t        *testing.T
	settings sandbox.Settings
	config   config.Config
	api      *fakeAPI
	nextHash int
}

func newBench(t *testing.T, settings sandbox.Settings) *bench {
	t.Helper()
	cfg, err := config.Load("", func(name string) string {
		if name == "YATO_JUDGE_TOKEN" {
			return "unused"
		}
		return ""
	})
	if err != nil {
		t.Fatal(err)
	}
	root := jailtest.Dir(t)
	cfg.WorkDir, cfg.CacheDir, cfg.TestlibPath = filepath.Join(root, "work"), filepath.Join(root, "cache"), jailtest.Testlib()
	// As the daemon keeps them: the work directory traversable by the jail's uid, the cache private.
	if err := os.Mkdir(cfg.WorkDir, 0o711); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(cfg.CacheDir, 0o700); err != nil {
		t.Fatal(err)
	}
	return &bench{t: t, settings: settings, config: cfg, api: &fakeAPI{files: map[string]string{}}}
}

// jailBench is a bench whose runs happen in real jails; skipped without nsjail.
func jailBench(t *testing.T) *bench { return newBench(t, jailtest.Settings(t)) }

// unitBench is a bench for what happens before anything runs in a jail.
func unitBench(t *testing.T) *bench { return newBench(t, sandbox.Settings{}) }

func (b *bench) runner() *runner.Runner { return runner.New(b.config, sandbox.New(b.settings), b.api) }

// hash is a made-up content hash; the runner only uses hashes as cache keys.
func (b *bench) hash() string {
	b.nextHash++
	return fmt.Sprintf("%064x", b.nextHash)
}

// cached puts content into the cache and returns its made-up hash.
func (b *bench) cached(content string) string {
	hash := b.hash()
	jailtest.WriteFile(b.t, filepath.Join(b.config.CacheDir, hash), content)
	return hash
}

type io struct{ input, output string }

var sums = []io{{"1 2\n", "3\n"}, {"5 -5\n", "0\n"}}

func (b *bench) task(language, code string, cases []io) judge.Task {
	task := judge.Task{SubmissionID: 1, ProblemID: 1, Language: language, Code: code, TimeLimitMs: 1000, MemoryLimitKb: 262144}
	for i, c := range cases {
		task.Testcases = append(task.Testcases, judge.Testcase{ID: i + 1, Ordinal: i, InputSHA256: b.cached(c.input), OutputSHA256: b.cached(c.output)})
	}
	return task
}

func (b *bench) judge(task judge.Task) judge.Report {
	b.t.Helper()
	report, err := b.runner().Judge(task, func(judge.Testcase, judge.TestResult) {})
	if err != nil {
		b.t.Fatalf("Judge: %v", err)
	}
	return report
}

func verdicts(report judge.Report) []judge.Verdict {
	var found []judge.Verdict
	for _, result := range report.Results {
		found = append(found, result.Verdict)
	}
	return found
}

func checkerSource(id int, source string) *judge.CheckerSource {
	return &judge.CheckerSource{SHA256: fmt.Sprintf("%064x", 0xc0de00+id), Source: source}
}

// splitChecker: the input is N; any two integers from 0 to N adding up to N
// are right, so no single expected output exists. Half the score for a zero part.
const splitChecker = `#include "testlib.h"
int main(int argc, char* argv[]) {
  registerTestlibCmd(argc, argv);
  const int n = inf.readInt();
  const int a = ouf.readInt(0, n, "a");
  const int b = ouf.readInt(0, n, "b");
  if (a + b != n) quitf(_wa, "%d + %d is not %d", a, b, n);
  if (a == 0 || b == 0) quitp(0.5, "a part is zero");
  if (ans.readInt() != n) quitf(_fail, "the answer file is wrong");
  quitf(_ok, "%d = %d + %d", n, a, b);
}
`

// ------------------------------------------------- before anything runs

func TestJudge_UnknownLanguage_IsAJudgeErrorNamingIt(t *testing.T) {
	b := unitBench(t)
	report := b.judge(b.task("cobol", "DISPLAY 'HI'.", sums))
	if report.Verdict == nil || *report.Verdict != judge.JudgeError || !strings.Contains(report.CompileMessage, `"cobol"`) {
		t.Errorf("report %+v", report)
	}
}

func TestJudge_TestcaseWhoseHashIsNotOne_IsRefused(t *testing.T) {
	b := unitBench(t)
	task := b.task("py3", "print(3)", sums)
	task.Testcases[1].OutputSHA256 = "../../etc/passwd"
	if _, err := b.runner().Judge(task, nil); err == nil || !strings.Contains(err.Error(), "malformed content hash") {
		t.Errorf("error = %v", err)
	}
}

func TestJudge_CheckerWhoseHashIsNotOne_IsRefused(t *testing.T) {
	b := unitBench(t)
	task := b.task("py3", "print(3)", sums)
	task.Checker = &judge.CheckerSource{SHA256: strings.Repeat("A", 64), Source: splitChecker}
	if _, err := b.runner().Judge(task, nil); err == nil || !strings.Contains(err.Error(), "malformed content hash") {
		t.Errorf("error = %v", err)
	}
}

func TestCheckToolchain_UnknownLanguage_IsNotConfigured(t *testing.T) {
	if err := unitBench(t).runner().CheckToolchain("cobol"); err == nil || err.Error() != "not configured" {
		t.Errorf("error = %v", err)
	}
}

func TestCheckToolchain_LanguageWithoutASample_IsAssumedToWork(t *testing.T) {
	b := unitBench(t)
	b.config.Languages["lua"] = config.LanguageSpec{Source: "main.lua", Run: []string{"/usr/bin/lua", "main.lua"}}
	if err := b.runner().CheckToolchain("lua"); err != nil {
		t.Errorf("error = %v", err)
	}
}

// shellLanguage is a language with no build step, as an operator may add
// one: the source runs as it is.
var shellLanguage = config.LanguageSpec{Source: "main.sh", Run: []string{"/bin/sh", "main.sh"}}

func TestJudge_SandboxThatCannotStartTheCompiler_IsAJudgeError(t *testing.T) {
	b := unitBench(t) // no nsjail to start
	report := b.judge(b.task("c", "int main(void) { return 0; }", sums))
	if report.Verdict == nil || *report.Verdict != judge.JudgeError || !strings.HasPrefix(report.CompileMessage, "Sandbox error: ") {
		t.Errorf("report %+v", report)
	}
}

func TestJudge_SandboxThatCannotStartTheProgram_IsAJudgeErrorOnEachTestcase(t *testing.T) {
	b := unitBench(t) // no nsjail to start
	b.config.Languages["sh"] = shellLanguage
	report := b.judge(b.task("sh", "echo 3", sums))
	if report.Verdict != nil || len(report.Results) != 2 {
		t.Fatalf("report %+v", report)
	}
	for _, result := range report.Results {
		if result.Verdict != judge.JudgeError || !strings.HasPrefix(result.Message, "Sandbox error: ") {
			t.Errorf("result %+v", result)
		}
	}
}

func TestJudge_TestdataDownload_AsksForTheTaskSubmission(t *testing.T) {
	b := unitBench(t) // no nsjail needed; the download happens before the run
	b.config.Languages["sh"] = shellLanguage
	task := b.task("sh", "echo 3", sums[:1])
	task.SubmissionID = 41
	task.Testcases[0].InputSHA256 = b.hash()
	b.api.files["1/input"] = "1 2\n"
	task.Testcases[0].OutputSHA256 = b.hash()
	b.api.files["1/output"] = "3\n"
	b.judge(task)
	if !slices.Equal(b.api.submissions, []int{41, 41}) {
		t.Errorf("downloads asked for submissions %v; want [41 41]", b.api.submissions)
	}
}

// ------------------------------------------------- in jails

func TestJudge_CorrectSolution_IsAcceptedOnEveryTestcase(t *testing.T) {
	b := jailBench(t)
	report := b.judge(b.task("py3", "print(sum(map(int, input().split())))", sums))
	if report.Verdict != nil || !slices.Equal(verdicts(report), []judge.Verdict{judge.Accepted, judge.Accepted}) ||
		report.Results[1].TestcaseID != 2 || report.Results[1].Score != 1 {
		t.Errorf("report %+v", report)
	}
}

func TestJudge_TestdataNotInTheCache_IsDownloadedOnce(t *testing.T) {
	b := jailBench(t)
	task := b.task("py3", "print(sum(map(int, input().split())))", sums[:1])
	task.Testcases[0].InputSHA256 = b.hash()
	b.api.files["1/input"] = "20 22\n"
	task.Testcases[0].OutputSHA256 = b.hash()
	b.api.files["1/output"] = "42\n"
	first, second := b.judge(task), b.judge(task)
	if !slices.Equal(append(verdicts(first), verdicts(second)...), []judge.Verdict{judge.Accepted, judge.Accepted}) || b.api.downloads != 2 {
		t.Errorf("verdicts %v, %v after %d downloads; want accepted twice after 2", verdicts(first), verdicts(second), b.api.downloads)
	}
}

func TestJudge_TestdataThatCannotBeDownloaded_IsAnError(t *testing.T) {
	b := jailBench(t)
	for _, kind := range []string{"input", "output"} {
		task := b.task("py3", "print(3)", sums[:1])
		if kind == "input" {
			task.Testcases[0].InputSHA256 = b.hash()
		} else {
			task.Testcases[0].OutputSHA256 = b.hash()
		}
		if _, err := b.runner().Judge(task, nil); err == nil || !strings.Contains(err.Error(), "404") {
			t.Errorf("%s: error = %v", kind, err)
		}
	}
}

const busyC = `#define _POSIX_C_SOURCE 200809L
#include <math.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
static long long parts[2];
static void* work(void* arg) {
  for (long k = 0; k < 1000; ++k) parts[(long)arg] += k;
  return NULL;
}
int main(void) {
  long long a, b;
  if (scanf("%lld %lld", &a, &b) != 2) return 1;
  char* big = malloc(64 << 20);
  memset(big, 1, 64 << 20);
  struct timespec now;
  clock_gettime(CLOCK_MONOTONIC, &now);
  srand((unsigned)now.tv_nsec);
  pthread_t thread;
  pthread_create(&thread, NULL, work, (void*)1);
  work((void*)0);
  pthread_join(thread, NULL);
  if (parts[0] != parts[1] || big[12345] != 1 || sqrt(4.0) != 2.0) return 2;
  printf("%lld\n", a + b);
}
`

const busyCpp = `#include <chrono>
#include <iostream>
#include <random>
#include <stdexcept>
#include <thread>
#include <unordered_map>
#include <vector>
int main() {
  std::ios::sync_with_stdio(false);
  std::cin.tie(nullptr);
  long long a, b;
  std::cin >> a >> b;
  std::vector<int> big(16 << 20, 1);
  std::mt19937 rng(std::random_device{}());
  const auto start = std::chrono::steady_clock::now();
  long long parts[2] = {};
  const auto work = [&parts](int i) {
    for (int k = 0; k < 1000; ++k) parts[i] += k;
  };
  std::thread thread(work, 1);
  work(0);
  thread.join();
  std::unordered_map<int, int> seen{{static_cast<int>(rng() % 10), 1}};
  try {
    throw std::runtime_error("caught");
  } catch (const std::exception&) {
  }
  if (parts[0] != parts[1] || big[12345] != 1 || std::chrono::steady_clock::now() < start) return 2;
  std::cout << a + b << '\n';
}
`

const busyPython = `import decimal, fractions, random, sys, threading, time
sys.setrecursionlimit(10**6)
threading.stack_size(64 << 20)
def depth(n):
    return 0 if n == 0 else depth(n - 1) + 1
found = []
thread = threading.Thread(target=lambda: found.append(depth(20000)))
thread.start()
thread.join()
a, b = map(int, sys.stdin.readline().split())
big = bytearray(64 << 20)
random.seed()
time.perf_counter()
decimal.Decimal(1) / 3
fractions.Fraction(1, 3)
assert found == [20000]
print(a + b)
`

func TestJudge_SolutionsUsingThreadsClockRandomnessAndMemory_AreAcceptedInEveryLanguage(t *testing.T) {
	b := jailBench(t)
	solutions := map[string]string{"c": busyC, "cpp": busyCpp, "cpp23": busyCpp, "py3": busyPython}
	// PyPy reserves over 1 GiB of address space for busyPython's recursion
	// limit, which only a judge with a memory cgroup leaves uncapped.
	if b.settings.MemoryCgroup != nil {
		solutions["pypy3"] = busyPython
	}
	if _, err := os.Stat("/usr/bin/clang"); err == nil {
		solutions["clang-c"] = busyC
	}
	if _, err := os.Stat("/usr/lib/x86_64-linux-gnu/libc++.so"); err == nil {
		solutions["clang-cpp17"] = busyCpp
	}
	for language, code := range solutions {
		report := b.judge(b.task(language, code, sums))
		if report.Verdict != nil || !slices.Equal(verdicts(report), []judge.Verdict{judge.Accepted, judge.Accepted}) {
			t.Errorf("%s: %+v", language, report)
		}
	}
}

func TestJudge_DeepRecursionWithinTheMemoryLimit_IsAccepted(t *testing.T) {
	b := jailBench(t)
	// About 100 MiB of stack, well past the usual 8 MiB.
	report := b.judge(b.task("c", `#include <stdio.h>
static long depth(long n) {
  volatile char pad[64];
  pad[0] = (char)n;
  return n == 0 ? 0 : depth(n - 1) + (pad[0] & 1);
}
int main(void) {
  long long a, b;
  if (scanf("%lld %lld", &a, &b) != 2) return 1;
  if (depth(1000000) != 500000) return 2;
  printf("%lld\n", a + b);
  return 0;
}
`, sums))
	if !slices.Equal(verdicts(report), []judge.Verdict{judge.Accepted, judge.Accepted}) {
		t.Errorf("report %+v", report)
	}
}

func TestJudge_EndlessRecursion_IsARuntimeErrorOrMemoryLimit(t *testing.T) {
	b := jailBench(t)
	report := b.judge(b.task("c", `#include <stdio.h>
static long depth(long n) {
  volatile char pad[64];
  pad[0] = (char)n;
  return depth(n + 1) + (pad[0] & 1);
}
int main(void) { printf("%ld\n", depth(0)); }
`, []io{{"", ""}}))
	if got := verdicts(report); len(got) != 1 || (got[0] != judge.RuntimeError && got[0] != judge.MemoryLimitExceeded) {
		t.Errorf("report %+v", report)
	}
}

func TestJudge_EachTestcase_GetsItsOwnVerdict(t *testing.T) {
	b := jailBench(t)
	report := b.judge(b.task("py3", "print(3)", sums))
	if !slices.Equal(verdicts(report), []judge.Verdict{judge.Accepted, judge.WrongAnswer}) || report.Results[1].Message != "Line 1 differs" {
		t.Errorf("report %+v", report)
	}
}

func TestJudge_StrictOutput_ComparesExactly(t *testing.T) {
	b := jailBench(t)
	task := b.task("py3", "print('3 ')", sums[:1])
	task.StrictOutput = true
	if got := verdicts(b.judge(task)); !slices.Equal(got, []judge.Verdict{judge.PresentationError}) {
		t.Errorf("verdicts %v", got)
	}
}

func TestJudge_NonZeroExit_IsARuntimeError(t *testing.T) {
	b := jailBench(t)
	report := b.judge(b.task("py3", "raise SystemExit(3)", []io{{"", ""}}))
	if report.Results[0].Verdict != judge.RuntimeError || report.Results[0].Message != "Exited with code 3" {
		t.Errorf("result %+v", report.Results[0])
	}
}

func TestJudge_Crash_IsARuntimeErrorNamingTheSignal(t *testing.T) {
	b := jailBench(t)
	report := b.judge(b.task("py3", "import os, signal\nos.kill(os.getpid(), signal.SIGSEGV)", []io{{"", ""}}))
	if report.Results[0].Verdict != judge.RuntimeError || report.Results[0].Message != "Killed by signal 11 (Segmentation fault)" {
		t.Errorf("result %+v", report.Results[0])
	}
}

func TestJudge_SlowSolution_IsATimeLimitCappedAtTheLimit(t *testing.T) {
	b := jailBench(t)
	result := b.judge(b.task("py3", "while True: pass", []io{{"", ""}})).Results[0]
	if result.Verdict != judge.TimeLimitExceeded || result.TimeMs != 1000 {
		t.Errorf("result %+v", result)
	}
}

func TestJudge_HungryWithACgroup_IsAMemoryLimit(t *testing.T) {
	b := jailBench(t)
	if b.settings.MemoryCgroup == nil {
		t.Skip("no memory cgroup (needs a writable cgroup v2 with the memory controller)")
	}
	task := b.task("py3", "b = bytearray(300 * 1024 * 1024)", []io{{"", ""}})
	task.MemoryLimitKb = 65536
	if got := verdicts(b.judge(task)); !slices.Equal(got, []judge.Verdict{judge.MemoryLimitExceeded}) {
		t.Errorf("verdicts %v", got)
	}
}

func TestJudge_CompileError_IsReportedWithTheCompilersMessage(t *testing.T) {
	b := jailBench(t)
	report := b.judge(b.task("c", "int main(void) { return undefined_name; }", sums))
	if report.Verdict == nil || *report.Verdict != judge.CompileError || !strings.Contains(report.CompileMessage, "undefined_name") ||
		len(report.Results) != 0 {
		t.Errorf("report %+v", report)
	}
}

func TestJudge_Progress_IsAnnouncedForEachTestcaseAsItFinishes(t *testing.T) {
	b := jailBench(t)
	type seen struct {
		ordinal int
		verdict judge.Verdict
	}
	var announced []seen
	_, err := b.runner().Judge(b.task("py3", "print(3)", sums), func(testcase judge.Testcase, result judge.TestResult) {
		if result.TestcaseID == testcase.ID {
			announced = append(announced, seen{testcase.Ordinal, result.Verdict})
		}
	})
	if want := []seen{{0, judge.Accepted}, {1, judge.WrongAnswer}}; err != nil || !slices.Equal(announced, want) {
		t.Errorf("announced %v (%v), want %v", announced, err, want)
	}
}

func TestJudge_CompileError_AnnouncesNothing(t *testing.T) {
	b := jailBench(t)
	announced := 0
	_, _ = b.runner().Judge(b.task("c", "int main(void) { return undefined_name; }", sums), func(judge.Testcase, judge.TestResult) { announced++ })
	if announced != 0 {
		t.Errorf("%d announcements", announced)
	}
}

func TestJudge_ProgramRewritingItsStandardInput_CannotChangeTheCachedInput(t *testing.T) {
	b := jailBench(t)
	// Reopening its standard input through /proc for writing reaches the very
	// file the judge opened, which belongs to the judge's own uid when the
	// judge runs without root (as in Docker). Rewriting the input to 4 would
	// make the checker read 4, for which "2 2" is a right split, and every
	// later run against that input would read 4 too.
	task := b.task("py3", `import os
try:
    fd = os.open('/proc/self/fd/0', os.O_WRONLY | os.O_TRUNC)
    os.write(fd, b'4\n')
except OSError:
    pass
print(2, 2)
`, []io{{"10\n", "10\n"}})
	task.Checker = checkerSource(1, splitChecker)
	got := verdicts(b.judge(task))
	cached := jailtest.ReadFile(filepath.Join(b.config.CacheDir, task.Testcases[0].InputSHA256))
	if !slices.Equal(got, []judge.Verdict{judge.WrongAnswer}) || cached != "10\n" {
		t.Errorf("verdicts %v, cached input %q", got, cached)
	}
}

// sources are the interactive tests' programs. Embedded, because the judge
// image runs this test binary as judge-selftest, far from the source tree.
//
//go:embed testdata/*.cpp
var sources embed.FS

func sourceFile(t *testing.T, name string) string {
	t.Helper()
	data, err := sources.ReadFile("testdata/" + name)
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}

func (b *bench) interactiveTask(solution string) judge.Task {
	task := b.task("cpp", solution, []io{{"37\n", ""}})
	task.Interactive = true
	task.Checker = checkerSource(3, sourceFile(b.t, "guess.cpp"))
	return task
}

func TestJudge_Interactive_CorrectSolutionIsAccepted(t *testing.T) {
	b := jailBench(t)
	if got := verdicts(b.judge(b.interactiveTask(sourceFile(t, "guess-ok.cpp")))); !slices.Equal(got, []judge.Verdict{judge.Accepted}) {
		t.Errorf("verdicts %v", got)
	}
}

func TestJudge_Interactive_ProgramThatForgetsToFlush_IsATimeLimit(t *testing.T) {
	b := jailBench(t)
	// Compile the interactor first, so the wait measured is the deadlock's.
	b.judge(b.interactiveTask(sourceFile(t, "guess-wrong.cpp")))
	started := time.Now()
	report := b.judge(b.interactiveTask(sourceFile(t, "guess-noflush.cpp")))
	if got := verdicts(report); !slices.Equal(got, []judge.Verdict{judge.TimeLimitExceeded}) {
		t.Errorf("verdicts %v", got)
	}
	// The program's wall limit ends the deadlock, plus room for the jail to stop.
	if waited := time.Since(started); waited > 3*time.Second+3*time.Second {
		t.Errorf("judging took %v, past the program's wall limit by more than 3 s", waited)
	}
}

func TestJudge_Interactive_UnaskedWrongAnswer_IsAWrongAnswer(t *testing.T) {
	b := jailBench(t)
	report := b.judge(b.interactiveTask(sourceFile(t, "guess-wrong.cpp")))
	if got := verdicts(report); !slices.Equal(got, []judge.Verdict{judge.WrongAnswer}) {
		t.Errorf("verdicts %v", got)
	}
	if len(report.Results) == 1 && report.Results[0].Message != "1 is not the number" {
		t.Errorf("message %q", report.Results[0].Message)
	}
}

// The docs promise twenty questions and then an answer, and some numbers need
// all twenty.
func TestJudge_Interactive_AnswerAfterTheLastQuestionIsAccepted(t *testing.T) {
	b := jailBench(t)
	task := b.interactiveTask(sourceFile(t, "guess-ok.cpp"))
	task.Testcases = b.task("cpp", "", []io{{"1\n", ""}, {"1000000\n", ""}, {"500000\n", ""}, {"999999\n", ""}, {"2\n", ""}, {"3\n", ""}}).Testcases
	for i, verdict := range verdicts(b.judge(task)) {
		if verdict != judge.Accepted {
			t.Errorf("testcase %d: verdict %v", i+1, verdict)
		}
	}
}

// slowReply answers a question only after the program has had time to exit.
const slowReply = `#include "testlib.h"
#include <unistd.h>
#include <iostream>
int main(int argc, char* argv[]) {
  registerInteraction(argc, argv);
  ouf.readInt();
  usleep(300000);
  std::cout << 1 << std::endl;
  ouf.readInt();
  quitf(_ok, "two numbers");
}
`

func TestJudge_Interactive_ProgramThatExitsBeforeTheReply_IsNotAJudgeError(t *testing.T) {
	b := jailBench(t)
	for _, test := range []struct {
		name, code string
		want       judge.Verdict
	}{
		{"exits", "#include <cstdio>\nint main() { puts(\"1\"); }", judge.WrongAnswer},
		{"answers without reading", "#include <cstdio>\nint main() { puts(\"1 2\"); }", judge.Accepted},
		{"crashes", "#include <cstdio>\n#include <cstdlib>\nint main() { puts(\"1\"); fflush(stdout); abort(); }", judge.RuntimeError},
	} {
		task := b.task("cpp", test.code, []io{{"0\n", ""}})
		task.Interactive, task.Checker = true, checkerSource(4, slowReply)
		report := b.judge(task)
		if got := verdicts(report); !slices.Equal(got, []judge.Verdict{test.want}) {
			t.Errorf("%s: verdicts %v, want %v (%q)", test.name, got, test.want, report.Results[0].Message)
		}
	}
}

func TestJudge_Interactive_CrashBeforeTheFirstQuestion_IsARuntimeError(t *testing.T) {
	b := jailBench(t)
	report := b.judge(b.interactiveTask("#include <cstdlib>\nint main() { abort(); }"))
	if got := verdicts(report); !slices.Equal(got, []judge.Verdict{judge.RuntimeError}) {
		t.Errorf("verdicts %v, message %q", got, report.Results[0].Message)
	}
}

func TestJudge_TestlibChecker_AcceptsAnyRightAnswerAndExplainsWrongOnes(t *testing.T) {
	b := jailBench(t)
	// Expected outputs hold N, which a plain comparison would never accept.
	task := b.task("py3", "n = int(input())\nprint(3, n - 3)", []io{{"10\n", "10\n"}, {"3\n", "3\n"}, {"2\n", "2\n"}})
	task.Checker = checkerSource(1, splitChecker)
	report := b.judge(task)
	if report.Verdict != nil || len(report.Results) != 3 {
		t.Fatalf("report %+v", report)
	}
	got := []judge.TestResult{report.Results[0], report.Results[1]}
	want := []judge.TestResult{
		{TestcaseID: 1, Verdict: judge.Accepted, Score: 1, Message: "10 = 3 + 7"},
		{TestcaseID: 2, Verdict: judge.WrongAnswer, Score: 0.5, Message: "a part is zero"},
	}
	for i := range got {
		got[i].TimeMs, got[i].MemoryKb = 0, 0
	}
	// -1 is outside the range the checker reads.
	third := report.Results[2]
	if !slices.Equal(got, want) || third.Verdict != judge.WrongAnswer || third.Score != 0 || !strings.Contains(third.Message, "violates the range") {
		t.Errorf("results %+v, %+v", got, third)
	}
}

func TestJudge_TestlibUnderAVersionedFileName_IsIncludedAsTestlibH(t *testing.T) {
	b := jailBench(t)
	versioned := filepath.Join(jailtest.Dir(t), "testlib-0.9.41.h")
	jailtest.WriteFile(t, versioned, jailtest.ReadFile(jailtest.Testlib()))
	b.config.TestlibPath = versioned
	task := b.task("py3", "print(3, 7)", []io{{"10\n", "10\n"}})
	task.Checker = checkerSource(1, splitChecker)
	if got := verdicts(b.judge(task)); !slices.Equal(got, []judge.Verdict{judge.Accepted}) {
		t.Errorf("verdicts %v", got)
	}
}

func TestJudge_FailedRun_IsNotCheckedByTheChecker(t *testing.T) {
	b := jailBench(t)
	task := b.task("py3", "print(1, 1)\nraise SystemExit(3)", []io{{"2\n", "2\n"}})
	task.Checker = checkerSource(1, splitChecker)
	if got := verdicts(b.judge(task)); !slices.Equal(got, []judge.Verdict{judge.RuntimeError}) {
		t.Errorf("verdicts %v", got)
	}
}

func TestJudge_CompiledChecker_IsCachedOnceUnderItsHash(t *testing.T) {
	b := jailBench(t)
	task := b.task("py3", "print(1, 1)", []io{{"2\n", "2\n"}})
	task.Checker = checkerSource(1, splitChecker)
	b.judge(task)
	entries, _ := os.ReadDir(b.config.CacheDir)
	cached := 0
	for _, entry := range entries {
		if strings.HasPrefix(entry.Name(), "checker-"+task.Checker.SHA256) {
			cached++
		}
	}
	// Same hash: the binary is reused, and nothing even looks at the source.
	task.Checker.Source = "this does not compile"
	if again := verdicts(b.judge(task)); cached != 1 || !slices.Equal(again, []judge.Verdict{judge.Accepted}) {
		t.Errorf("%d cached checkers; verdicts from the cache %v", cached, again)
	}
}

func TestJudge_CheckerAnotherJudgeWithOurPIDIsBuilding_IsLeftAlone(t *testing.T) {
	b := jailBench(t)
	task := b.task("py3", "print(1, 1)", []io{{"2\n", "2\n"}})
	task.Checker = checkerSource(1, splitChecker)
	b.judge(task)
	cached, _ := filepath.Glob(filepath.Join(b.config.CacheDir, "checker-*"))
	if len(cached) != 1 {
		t.Fatalf("cached checkers %v", cached)
	}
	// Judges in other containers on the same volume often have the same PID.
	pid := os.Getpid()
	theirs := []string{
		filepath.Join(b.config.WorkDir, fmt.Sprintf(".checker-%d", pid), "box", "checker.cpp"),
		fmt.Sprintf("%s.part-%d", cached[0], pid),
	}
	for _, path := range theirs {
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		jailtest.WriteFile(t, path, "theirs")
	}
	_ = os.Remove(cached[0])
	b.judge(task)
	for _, path := range theirs {
		if content, err := os.ReadFile(path); string(content) != "theirs" {
			t.Errorf("%s is now %q (%v)", path, content, err)
		}
	}
}

func TestJudge_CheckerBuiltByAnotherCompilerCommand_IsAnotherCacheEntry(t *testing.T) {
	b := jailBench(t)
	task := b.task("py3", "print(1, 1)", []io{{"2\n", "2\n"}})
	task.Checker = checkerSource(1, splitChecker)
	b.judge(task)
	task.Checker.Source = "this does not compile"
	b.config.CheckerCompile = slices.Insert(b.config.CheckerCompile, 1, "-DNDEBUG")
	if report := b.judge(task); report.Verdict == nil || *report.Verdict != judge.JudgeError {
		t.Errorf("report %+v", report)
	}
}

func TestJudge_CheckerThatDoesNotCompile_IsAJudgeErrorWithTheCompilersMessage(t *testing.T) {
	b := jailBench(t)
	task := b.task("py3", "print(1, 1)", []io{{"2\n", "2\n"}})
	task.Checker = checkerSource(2, "#include \"testlib.h\"\nint main() { return undefined_name; }\n")
	report := b.judge(task)
	if report.Verdict == nil || *report.Verdict != judge.JudgeError || !strings.Contains(report.CompileMessage, "checker does not compile") ||
		!strings.Contains(report.CompileMessage, "undefined_name") || len(report.Results) != 0 {
		t.Errorf("report %+v", report)
	}
}

func TestJudge_CheckerThatNeedsAMissingTestlib_SaysWhatIsMissing(t *testing.T) {
	b := jailBench(t)
	b.config.TestlibPath = "/nonexistent/testlib.h"
	task := b.task("py3", "print(1, 1)", []io{{"2\n", "2\n"}})
	task.Checker = checkerSource(2, splitChecker)
	if report := b.judge(task); !strings.Contains(report.CompileMessage, "no testlib.h") {
		t.Errorf("compile message %q", report.CompileMessage)
	}
}

func TestJudge_CheckerThatFailsCrashesOrHangs_IsAJudgeErrorForThatTestcase(t *testing.T) {
	b := jailBench(t)
	b.config.CheckerTimeMs = 500
	cases := []struct {
		name, source, message string
	}{
		// The answer file disagrees with the input, which the checker reports with _fail.
		{"fails", splitChecker, "The checker failed: the answer file is wrong"},
		{"crashes", "#include <cstdlib>\nint main() { std::abort(); }\n", "The checker was killed by signal 6 (Aborted)"},
		{"hangs", "int main() { for (;;) {} }\n", "The checker ran out of time"},
	}
	for i, c := range cases {
		task := b.task("py3", "print(1, 1)", []io{{"2\n", "3\n"}})
		task.Checker = checkerSource(10+i, c.source)
		if result := b.judge(task).Results[0]; result.Verdict != judge.JudgeError || result.Message != c.message {
			t.Errorf("%s: result %+v", c.name, result)
		}
	}
}

func TestJudge_Checker_SeesItsThreeFilesReadOnlyAndNothingElse(t *testing.T) {
	b := jailBench(t)
	task := b.task("py3", "print('out')", []io{{"in\n", "ans\n"}})
	// No testlib: the exit status is enough. Fails unless the files hold
	// what they should, are read-only, and the submission's box is absent.
	task.Checker = checkerSource(5, `#include <cstdio>
#include <fstream>
#include <string>
static std::string slurp(const char* path) {
  std::ifstream file(path);
  std::string text;
  std::getline(file, text);
  return text;
}
int main(int argc, char* argv[]) {
  if (argc != 4) return 3;
  if (slurp(argv[1]) != "in" || slurp(argv[2]) != "out" || slurp(argv[3]) != "ans") return 3;
  if (std::ofstream(argv[2], std::ios::app).is_open()) return 3;
  if (std::ifstream("main.py").is_open() || std::ifstream("../box/main.py").is_open()) return 3;
  if (std::ofstream("scratch").is_open()) return 3;
  std::fputs("checked without testlib", stderr);
  return 0;
}
`)
	if result := b.judge(task).Results[0]; result.Verdict != judge.Accepted || result.Message != "checked without testlib" {
		t.Errorf("result %+v", result)
	}
}

func TestJudge_CheckerOnATestcaseWhoseInputIsItsAnswer_SeesBothFiles(t *testing.T) {
	b := jailBench(t)
	task := b.task("py3", "print(input())", nil)
	same := b.cached("echo\n") // one file in the cache, both input and answer
	task.Testcases = []judge.Testcase{{ID: 1, InputSHA256: same, OutputSHA256: same}}
	task.Checker = checkerSource(6, `#include <fstream>
#include <string>
static std::string slurp(const char* path) {
  std::ifstream file(path);
  std::string text;
  std::getline(file, text);
  return text;
}
int main(int, char* argv[]) { return slurp(argv[1]) == "echo" && slurp(argv[3]) == "echo" ? 0 : 1; }
`)
	if result := b.judge(task).Results[0]; result.Verdict != judge.Accepted {
		t.Errorf("result %+v", result)
	}
}

func TestJudge_WorkDirectory_IsRemovedAfterwards(t *testing.T) {
	b := jailBench(t)
	b.judge(b.task("py3", "print(3)", sums))
	if entries, _ := os.ReadDir(b.config.WorkDir); len(entries) != 0 {
		t.Errorf("left %v", entries)
	}
}

func TestJudge_SameSubmissionAnotherJudgeWithOurPIDIsJudging_IsLeftAlone(t *testing.T) {
	b := jailBench(t)
	task := b.task("py3", "print(3)", sums)
	// A claim that expired mid-run: another judge on the volume, often with
	// our PID, judges this submission too.
	theirs := filepath.Join(b.config.WorkDir, fmt.Sprintf("%d-%d", task.SubmissionID, os.Getpid()), "box", "main.py")
	if err := os.MkdirAll(filepath.Dir(theirs), 0o755); err != nil {
		t.Fatal(err)
	}
	jailtest.WriteFile(t, theirs, "theirs")
	b.judge(task)
	if content, err := os.ReadFile(theirs); string(content) != "theirs" {
		t.Errorf("the other judge's source is now %q (%v)", content, err)
	}
}

func TestCheckToolchain_WorkingLanguages_Pass(t *testing.T) {
	r := jailBench(t).runner()
	for _, language := range []string{"c", "cpp", "py3", "pypy3"} {
		if err := r.CheckToolchain(language); err != nil {
			t.Errorf("%s: %v", language, err)
		}
	}
}

func TestCheckToolchain_AnotherJudgeWithOurPIDChecking_IsLeftAlone(t *testing.T) {
	b := jailBench(t)
	// Judges in other containers on the same volume often have the same PID.
	theirs := filepath.Join(b.config.WorkDir, fmt.Sprintf(".check-py3-%d", os.Getpid()), "box", "main.py")
	if err := os.MkdirAll(filepath.Dir(theirs), 0o755); err != nil {
		t.Fatal(err)
	}
	jailtest.WriteFile(t, theirs, "theirs")
	if err := b.runner().CheckToolchain("py3"); err != nil {
		t.Fatal(err)
	}
	if content, err := os.ReadFile(theirs); string(content) != "theirs" {
		t.Errorf("the other judge's source is now %q (%v)", content, err)
	}
}

func TestCheckToolchain_CompilerWithoutItsLibrary_FailsNamingTheHeader(t *testing.T) {
	b := jailBench(t)
	b.config.Languages["broken"] = config.LanguageSpec{Source: "main.cpp", Compile: []string{"/usr/bin/g++", "-nostdinc++", "-o", "main", "main.cpp"}, Run: []string{"./main"}}
	if err := b.runner().CheckToolchain("broken"); err == nil || !strings.Contains(err.Error(), "iostream") {
		t.Errorf("error = %v", err)
	}
}

const cpp23Program = `#include <expected>
#include <iostream>
#include <ranges>
std::expected<int, const char*> half(int n) {
  if (n % 2) return std::unexpected("odd");
  return n / 2;
}
int main() {
  auto squares = std::views::iota(1, 5) | std::views::transform([](int x) { return x * x; });
  for (int s : squares) std::cout << s << ' ';
  std::cout << half(8).value_or(-1) << ' ' << half(7).error() << ' ';
#ifdef _LIBCPP_VERSION
  std::cout << "libc++\n";
#else
  std::cout << "libstdc++\n";
#endif
}
`

func TestJudge_CPP23_CompilesWithEachStandardLibrary(t *testing.T) {
	b := jailBench(t)
	want := map[string]string{"cpp23": "1 4 9 16 4 odd libstdc++\n"}
	if _, err := os.Stat("/usr/lib/x86_64-linux-gnu/libc++.so"); err == nil {
		want["clang-cpp23"] = "1 4 9 16 4 odd libc++\n"
	}
	for language, output := range want {
		if got := verdicts(b.judge(b.task(language, cpp23Program, []io{{"", output}}))); !slices.Equal(got, []judge.Verdict{judge.Accepted}) {
			t.Errorf("%s: verdicts %v", language, got)
		}
	}
}

func TestJudge_PyPy3_SyntaxNewerThanItsPython_IsACompileError(t *testing.T) {
	b := jailBench(t)
	// Template strings came with Python 3.14; Debian's PyPy implements 3.12.
	report := b.judge(b.task("pypy3", "print(t\"{1 + 1}\")\n", sums))
	if report.Verdict == nil || *report.Verdict != judge.CompileError || !strings.Contains(report.CompileMessage, "SyntaxError") {
		t.Errorf("report %+v", report)
	}
}

func TestJudge_PyPy3_InLessMemoryThanItNeeds_IsAMemoryLimit(t *testing.T) {
	b := jailBench(t)
	task := b.task("pypy3", "print(3)", []io{{"", "3\n"}})
	task.MemoryLimitKb = 32768
	if got := verdicts(b.judge(task)); !slices.Equal(got, []judge.Verdict{judge.MemoryLimitExceeded}) {
		t.Errorf("verdicts %v", got)
	}
}

func TestJudge_PyPy3_Nursery_IsTheSameOnEveryMachine(t *testing.T) {
	b := jailBench(t)
	// Left alone, PyPy makes it half of the CPU's last-level cache, and the
	// memory a solution uses would depend on the judge's hardware.
	report := b.judge(b.task("pypy3", "import gc\nprint(gc.get_stats().nursery_size)\n", []io{{"", "4.0MB\n"}}))
	if got := verdicts(report); !slices.Equal(got, []judge.Verdict{judge.Accepted}) {
		t.Errorf("report %+v", report)
	}
}

func TestJudge_PyPy3_InteractiveSolutionThatFlushes_IsAccepted(t *testing.T) {
	b := jailBench(t)
	task := b.interactiveTask(`low, high = 1, 1000000
while True:
    mid = (low + high) // 2
    print("?", mid, flush=True)
    answer = input()
    if answer == "=":
        print("!", mid, flush=True)
        break
    if answer == ">":
        low = mid + 1
    else:
        high = mid - 1
`)
	task.Language = "pypy3"
	if got := verdicts(b.judge(task)); !slices.Equal(got, []judge.Verdict{judge.Accepted}) {
		t.Errorf("verdicts %v", got)
	}
}

func TestJudge_LanguageWithoutACompileStep_RunsItsSource(t *testing.T) {
	b := jailBench(t)
	b.config.Languages["sh"] = shellLanguage
	report := b.judge(b.task("sh", "read a b\necho $((a + b))\n", sums))
	if report.Verdict != nil || !slices.Equal(verdicts(report), []judge.Verdict{judge.Accepted, judge.Accepted}) {
		t.Errorf("report %+v", report)
	}
}

func TestJudge_CompilationPastTheTimeLimit_IsACompileErrorSayingSo(t *testing.T) {
	b := jailBench(t)
	b.config.CompileTimeMs = 300
	b.config.Languages["slow"] = config.LanguageSpec{Source: "main.sh", Compile: []string{"/bin/sh", "-c", "while :; do :; done"}, Run: shellLanguage.Run}
	report := b.judge(b.task("slow", "echo 3", sums))
	if report.Verdict == nil || *report.Verdict != judge.CompileError || !strings.HasPrefix(report.CompileMessage, "Compilation timed out") {
		t.Errorf("report %+v", report)
	}
}

func TestJudge_CompilerFailingWithoutAMessage_IsACompileErrorSayingSo(t *testing.T) {
	b := jailBench(t)
	b.config.Languages["mute"] = config.LanguageSpec{Source: "main.sh", Compile: []string{"/bin/false"}, Run: shellLanguage.Run}
	report := b.judge(b.task("mute", "echo 3", sums))
	if report.Verdict == nil || *report.Verdict != judge.CompileError || report.CompileMessage != "Compilation failed" {
		t.Errorf("report %+v", report)
	}
}

func TestJudge_OutputPastTheConfiguredLimit_IsAnOutputLimit(t *testing.T) {
	b := jailBench(t)
	b.config.OutputLimitKb = 64 // rounded up to 1 MiB; the default is 64 MiB
	// Python ignores SIGXFSZ: its write past the limit fails, and it exits with an error.
	report := b.judge(b.task("py3", "print('x' * (2 << 20))", []io{{"", ""}}))
	if got := verdicts(report); !slices.Equal(got, []judge.Verdict{judge.OutputLimitExceeded}) {
		t.Errorf("verdicts %v (%+v)", got, report.Results)
	}
}

func TestJudge_ForbiddenSystemCall_IsARestrictedFunction(t *testing.T) {
	b := jailBench(t)
	report := b.judge(b.task("py3", "import os\nos.unshare(os.CLONE_NEWUSER)", []io{{"", ""}}))
	if result := report.Results[0]; result.Verdict != judge.RestrictedFunction || result.Message != "The program used a forbidden system call" {
		t.Errorf("result %+v", result)
	}
}

func TestJudge_CheckerPastItsMemoryLimit_IsAJudgeError(t *testing.T) {
	b := jailBench(t)
	if b.settings.MemoryCgroup == nil {
		t.Skip("no memory cgroup (needs a writable cgroup v2 with the memory controller)")
	}
	b.config.CheckerMemoryKb = 65536
	task := b.task("py3", "print(1)", []io{{"", "1\n"}})
	// Touches every page, through volatile so the compiler keeps the allocation.
	task.Checker = checkerSource(20, `#include <cstdlib>
int main() {
  const std::size_t size = std::size_t(300) << 20;
  volatile char* memory = static_cast<char*>(std::malloc(size));
  for (std::size_t i = 0; i < size; i += 4096) memory[i] = 1;
  return 0;
}
`)
	if result := b.judge(task).Results[0]; result.Verdict != judge.JudgeError || result.Message != "The checker ran out of memory" {
		t.Errorf("result %+v", result)
	}
}

func TestCheckToolchain_SampleThatFailsOrPrintsSomethingElse_SaysWhich(t *testing.T) {
	b := jailBench(t)
	for code, want := range map[string]string{
		"raise SystemExit(1)": "the sample program did not run",
		"print('no')":         "the sample program printed the wrong output",
	} {
		b.config.Languages["odd"] = config.LanguageSpec{Source: "main.py", Run: []string{"/usr/bin/python3", "-c", code}}
		if err := b.runner().CheckToolchain("odd"); err == nil || err.Error() != want {
			t.Errorf("%s: error = %v, want %q", code, err, want)
		}
	}
}
