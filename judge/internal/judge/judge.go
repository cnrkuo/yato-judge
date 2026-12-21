// Package judge holds the types the judge's packages share: what the API hands
// out to judge, and what goes back.
package judge

import (
	"fmt"
	"io"
	"os"
	"time"
)

// Verdict codes. They must match Verdict in packages/contract/src/enums.ts:
// they travel as plain integers.
type Verdict int

const (
	Accepted            Verdict = 20
	PresentationError   Verdict = 25
	WrongAnswer         Verdict = 30
	OutputLimitExceeded Verdict = 35
	RuntimeError        Verdict = 40
	TimeLimitExceeded   Verdict = 50
	MemoryLimitExceeded Verdict = 60
	RestrictedFunction  Verdict = 65
	CompileError        Verdict = 70
	JudgeError          Verdict = 80
)

// String is the verdict as the website names it (VERDICT_LABEL in
// packages/contract/src/enums.ts).
func (v Verdict) String() string {
	switch v {
	case Accepted:
		return "Accepted"
	case PresentationError:
		return "Presentation Error"
	case WrongAnswer:
		return "Wrong Answer"
	case OutputLimitExceeded:
		return "Output Limit Exceeded"
	case RuntimeError:
		return "Runtime Error"
	case TimeLimitExceeded:
		return "Time Limit Exceeded"
	case MemoryLimitExceeded:
		return "Memory Limit Exceeded"
	case RestrictedFunction:
		return "Restricted Function"
	case CompileError:
		return "Compile Error"
	case JudgeError:
		return "Judge Error"
	default:
		return fmt.Sprintf("Verdict %d", int(v))
	}
}

// Variant is what one language variant uses on this machine, reported on every fetch.
type Variant struct {
	Language  string   `json:"language"`
	Toolchain string   `json:"toolchain,omitempty"`
	Version   string   `json:"version,omitempty"`
	Compile   []string `json:"compile,omitempty"`
}

// Testcase is one testcase of a task. Its files are named by their content hash.
type Testcase struct {
	ID           int    `json:"id"`
	Ordinal      int    `json:"ordinal"`
	InputSHA256  string `json:"inputSha256"`
	OutputSHA256 string `json:"outputSha256"`
}

// CheckerSource is a problem's own checker; see checker.Interpret for how its runs are read.
type CheckerSource struct {
	// SHA256 is the hash of Source, computed by the API; it names the compiled checker in the cache.
	SHA256 string `json:"sha256"`
	// Source is C++, normally with testlib.h.
	Source string `json:"source"`
}

// Task is one submission to judge, as handed out by POST /judge/fetch.
type Task struct {
	SubmissionID  int        `json:"submissionId"`
	ProblemID     int        `json:"problemId"`
	Language      string     `json:"language"`
	Code          string     `json:"code"`
	TimeLimitMs   int64      `json:"timeLimitMs"`
	MemoryLimitKb int64      `json:"memoryLimitKb"`
	Testcases     []Testcase `json:"testcases"`
	// Checker is nil for a plain comparison with the expected output.
	Checker *CheckerSource `json:"checker"`
	// StrictOutput says, without a checker, whether every space and line break must match.
	StrictOutput bool `json:"strictOutput"`
	// Interactive says the checker is an interactor, which talks to the program
	// through its standard streams; the expected output is unused.
	Interactive bool `json:"interactive"`
}

// TestResult is the outcome of one testcase.
type TestResult struct {
	TestcaseID int
	Verdict    Verdict
	TimeMs     int64
	MemoryKb   int64
	// Score is the fraction of the testcase's score awarded, 0 to 1.
	Score   float64
	Message string
}

// Report is sent back with POST /judge/report.
type Report struct {
	SubmissionID int
	// Verdict is set when the run never reached the testcases (a compile or judge error).
	Verdict        *Verdict
	CompileMessage string
	Results        []TestResult
}

// Failed is a report for a run that never reached the testcases.
func Failed(submissionID int, verdict Verdict, message string) Report {
	return Report{SubmissionID: submissionID, Verdict: &verdict, CompileMessage: message}
}

// LogOutput is where Log writes; tests may silence it.
var LogOutput io.Writer = os.Stderr

// Line is a log line with a timestamp, in UTC (2026-11-14T11:09:32Z [INFO] …)
// so logs read the same on every host.
func Line(level, format string, args ...any) string {
	return fmt.Sprintf("%s [%s] %s\n", time.Now().UTC().Format(time.RFC3339), level, fmt.Sprintf(format, args...))
}

// Log writes one Line to LogOutput, in a single Write.
func Log(level, format string, args ...any) {
	io.WriteString(LogOutput, Line(level, format, args...))
}
