// Package checker decides whether a program's output is right: the default
// comparison with the expected output, and reading a problem's own checker.
package checker

import (
	"errors"
	"fmt"
	"math"
	"os"
	"slices"
	"strconv"
	"strings"

	"github.com/cnrkuo/yato-judge/judge/internal/judge"
)

// Outcome is a checker's decision on one testcase.
type Outcome struct {
	Verdict judge.Verdict
	// Score is the fraction of the testcase's score awarded, 0 to 1.
	Score   float64
	Message string
}

// Comparison is how strictly the default checker reads whitespace (a problem's setting).
type Comparison int

const (
	// Lenient ignores trailing whitespace on a line and trailing blank lines.
	Lenient Comparison = iota
	// Exact counts every space and line break; only CRLF is read as LF.
	Exact
)

// isSpace is C's isspace in the "C" locale: what the judge has always counted as whitespace.
func isSpace(c byte) bool {
	return c == ' ' || c == '\t' || c == '\r' || c == '\n' || c == '\v' || c == '\f'
}

func trimRightSpace(s string) string {
	for s != "" && isSpace(s[len(s)-1]) {
		s = s[:len(s)-1]
	}
	return s
}

func trimSpace(s string) string {
	for s != "" && isSpace(s[0]) {
		s = s[1:]
	}
	return trimRightSpace(s)
}

// normalizedLines is the lines without their trailing whitespace, minus trailing blank lines.
func normalizedLines(text string) []string {
	lines := strings.Split(text, "\n")
	for i, line := range lines {
		lines[i] = trimRightSpace(line)
	}
	for len(lines) > 0 && lines[len(lines)-1] == "" {
		lines = lines[:len(lines)-1]
	}
	return lines
}

func sameTokens(a, b string) bool {
	split := func(r rune) bool { return r < 0x80 && isSpace(byte(r)) }
	return slices.Equal(strings.FieldsFunc(a, split), strings.FieldsFunc(b, split))
}

// withoutCR reads CRLF as LF; a lone CR stays.
func withoutCR(text string) string {
	return strings.ReplaceAll(text, "\r\n", "\n")
}

// firstDifferingLine is the line, counted from 1, where two texts first differ.
func firstDifferingLine(a, b string) int {
	same := 0
	for same < len(a) && same < len(b) && a[same] == b[same] {
		same++
	}
	return 1 + strings.Count(a[:same], "\n")
}

// wrongAnswer names the first line that differs, ignoring trailing whitespace,
// without revealing the expected content.
func wrongAnswer(expected, actual string) Outcome {
	want, got := normalizedLines(expected), normalizedLines(actual)
	line := 0
	for line < len(want) && line < len(got) && want[line] == got[line] {
		line++
	}
	var message string
	switch {
	case line >= len(got):
		message = fmt.Sprintf("Output ends early: expected %d lines, got %d", len(want), len(got))
	case line >= len(want):
		message = fmt.Sprintf("Extra output after line %d", len(want))
	default:
		message = fmt.Sprintf("Line %d differs", line+1)
	}
	return Outcome{judge.WrongAnswer, 0, message}
}

// Compare is the default checker, comparing the contestant's output with the expected one.
//
//   - Accepted: identical, after dropping trailing whitespace on every line and
//     trailing blank lines when the comparison is lenient, or with CRLF read as
//     LF when it is exact.
//   - Presentation Error: the whitespace-separated tokens match but the layout
//     differs; an exact comparison names the first line that differs.
//   - Wrong Answer otherwise, naming the first differing line.
func Compare(expected, actual string, comparison Comparison) Outcome {
	if comparison == Exact {
		want, got := withoutCR(expected), withoutCR(actual)
		if want == got {
			return Outcome{judge.Accepted, 1, ""}
		}
		if sameTokens(want, got) {
			return Outcome{judge.PresentationError, 0, fmt.Sprintf(
				"Tokens match, but whitespace or line breaks differ, from line %d", firstDifferingLine(want, got))}
		}
		return wrongAnswer(expected, actual)
	}
	if slices.Equal(normalizedLines(expected), normalizedLines(actual)) {
		return Outcome{judge.Accepted, 1, ""}
	}
	if sameTokens(expected, actual) {
		return Outcome{judge.PresentationError, 0, "Tokens match but whitespace or line breaks differ"}
	}
	return wrongAnswer(expected, actual)
}

// CompareFiles compares the files at the two paths with Compare.
func CompareFiles(expectedPath, actualPath string, comparison Comparison) Outcome {
	expected, err := os.ReadFile(expectedPath)
	if err != nil {
		return Outcome{judge.JudgeError, 0, "Cannot read the expected output"}
	}
	actual, err := os.ReadFile(actualPath)
	if err != nil {
		return Outcome{judge.JudgeError, 0, "Cannot read the program output"}
	}
	return Compare(string(expected), string(actual), comparison)
}

// leadingNumber parses the longest number at the start of text, as C's strtod
// does, and returns it with the rest; false when there is none or it is not finite.
func leadingNumber(text string) (float64, string, bool) {
	for text != "" && isSpace(text[0]) {
		text = text[1:]
	}
	for end := min(len(text), 64); end > 0; end-- {
		value, err := strconv.ParseFloat(text[:end], 64)
		// Out of range is still the whole number (strtod reads it all), not a
		// cue to try a shorter one: 1e999 is infinite, not 1e99.
		if err != nil && !errors.Is(err, strconv.ErrRange) {
			continue
		}
		if math.IsNaN(value) || math.IsInf(value, 0) {
			return 0, text, false
		}
		return value, text[end:], true
	}
	return 0, text, false
}

func partial(fraction float64, message string) Outcome {
	score := min(max(fraction, 0), 1)
	verdict := judge.WrongAnswer
	if score >= 1 {
		verdict = judge.Accepted
	}
	return Outcome{verdict, score, trimSpace(message)}
}

// Interpret reads the result of a problem's own checker, run as
// `checker <input> <output> <answer>`: its exit status and what it wrote to
// stderr. It follows testlib.h's conventions, which plain checkers can imitate:
//
//	exit  stderr starts with       outcome
//	0     ok                       Accepted
//	1     wrong answer             Wrong Answer
//	2, 4  wrong output format      Presentation Error
//	8     unexpected eof           Wrong Answer
//	7     points X                 X of the testcase's score, 0 to 1
//	any   partially correct (N)    N/200 of the testcase's score
//	3     FAIL                     Judge Error: the checker gave up
//
// A full score is Accepted, anything less Wrong Answer. Every other exit
// status is a Judge Error. The rest of stderr becomes the message.
func Interpret(exitCode int, report string) Outcome {
	text := trimSpace(report)

	// Scores travel in the text: testlib's exit status for "partially correct"
	// is the bare N, which collides with the statuses below.
	if rest, ok := strings.CutPrefix(text, "points "); ok {
		points, rest, ok := leadingNumber(rest)
		if !ok {
			return Outcome{judge.JudgeError, 0, "The checker reported points without a number"}
		}
		return partial(points, rest)
	}
	if rest, ok := strings.CutPrefix(text, "partially correct ("); ok {
		units, rest, ok := leadingNumber(rest)
		rest, closed := strings.CutPrefix(rest, ")")
		if !ok || !closed {
			return Outcome{judge.JudgeError, 0, "The checker reported a malformed partial score"}
		}
		return partial(units/200, rest)
	}

	// testlib's label says nothing the verdict does not.
	for _, label := range []string{"ok", "wrong answer", "wrong output format", "unexpected eof", "FAIL"} {
		if rest, ok := strings.CutPrefix(text, label); ok && (rest == "" || isSpace(rest[0])) {
			text = trimSpace(rest)
			break
		}
	}
	switch exitCode {
	case 0:
		return Outcome{judge.Accepted, 1, text}
	case 1, 8:
		return Outcome{judge.WrongAnswer, 0, text}
	case 2, 4:
		return Outcome{judge.PresentationError, 0, text}
	case 3:
		return Outcome{judge.JudgeError, 0, "The checker failed: " + text}
	case 7:
		return Outcome{judge.JudgeError, 0, "The checker reported points without a number"}
	default:
		return Outcome{judge.JudgeError, 0, fmt.Sprintf("The checker exited with unexpected status %d", exitCode)}
	}
}
