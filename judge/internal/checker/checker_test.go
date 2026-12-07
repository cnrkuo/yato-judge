package checker

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/cnrkuo/yato-judge/judge/internal/judge"
)

func TestCompare_Lenient_AcceptsOutputThatMatchesAfterTrailingWhitespace(t *testing.T) {
	for _, actual := range []string{"1 2\n3\n", "1 2  \r\n3", "1 2\n3\n\n\n"} {
		if got := Compare("1 2\n3\n", actual, Lenient); got != (Outcome{judge.Accepted, 1, ""}) {
			t.Errorf("Compare(%q) = %+v, want a full-score Accepted", actual, got)
		}
	}
}

func TestCompare_Lenient_AcceptsEmptyOutputForEmptyAnswer(t *testing.T) {
	if got := Compare("", "", Lenient).Verdict; got != judge.Accepted {
		t.Errorf("verdict = %v, want Accepted", got)
	}
}

func TestCompare_Lenient_CallsSameTokensInAnotherLayoutAPresentationError(t *testing.T) {
	for _, actual := range []string{"1\n2\n3\n", " 1 2\n3\n"} {
		want := Outcome{judge.PresentationError, 0, "Tokens match but whitespace or line breaks differ"}
		if got := Compare("1 2\n3\n", actual, Lenient); got != want {
			t.Errorf("Compare(%q) = %+v, want %+v", actual, got, want)
		}
	}
}

func TestCompare_WrongOutput_SaysWhereItDiffers(t *testing.T) {
	cases := []struct{ expected, actual, message string }{
		{"1 2\n3\n", "1 2\n4\n", "Line 2 differs"},
		{"1\n2\n", "1\n", "Output ends early: expected 2 lines, got 1"},
		{"1\n", "1\n2\n", "Extra output after line 1"},
		{"abc", "ABC", "Line 1 differs"},
	}
	for _, c := range cases {
		want := Outcome{judge.WrongAnswer, 0, c.message}
		if got := Compare(c.expected, c.actual, Lenient); got != want {
			t.Errorf("Compare(%q, %q) = %+v, want %+v", c.expected, c.actual, got, want)
		}
	}
}

func TestCompare_Exact_AcceptsTheSameTextWithAnyLineEndings(t *testing.T) {
	cases := []struct{ expected, actual string }{{"1 2\n3\n", "1 2\n3\n"}, {"", ""}, {"1 2\r\n3\r\n", "1 2\n3\n"}, {"1\n", "1\r\n"}}
	for _, c := range cases {
		if got := Compare(c.expected, c.actual, Exact).Verdict; got != judge.Accepted {
			t.Errorf("Compare(%q, %q) = %v, want Accepted", c.expected, c.actual, got)
		}
	}
}

func TestCompare_Exact_CallsOtherWhitespaceAPresentationErrorFromItsLine(t *testing.T) {
	cases := []struct{ expected, actual, message string }{
		{"1 2\n3\n", "1 2  \n3\n", "Tokens match, but whitespace or line breaks differ, from line 1"},
		{"1\n", "1\n\n", "Tokens match, but whitespace or line breaks differ, from line 2"},
		{"1\n", "1", "Tokens match, but whitespace or line breaks differ, from line 1"},
		{"1\n2\n", "1\n2 \n", "Tokens match, but whitespace or line breaks differ, from line 2"},
	}
	for _, c := range cases {
		want := Outcome{judge.PresentationError, 0, c.message}
		if got := Compare(c.expected, c.actual, Exact); got != want {
			t.Errorf("Compare(%q, %q) = %+v, want %+v", c.expected, c.actual, got, want)
		}
	}
}

func TestCompare_Exact_CallsOtherDifferencesAWrongAnswer(t *testing.T) {
	want := Outcome{judge.WrongAnswer, 0, "Line 2 differs"}
	if got := Compare("1\n2\n", "1\n3\n", Exact); got != want {
		t.Errorf("got %+v, want %+v", got, want)
	}
}

func TestCompareFiles_ReadsBothFiles(t *testing.T) {
	dir := t.TempDir()
	write(t, filepath.Join(dir, "expected"), "42\n")
	write(t, filepath.Join(dir, "actual"), "42\n")
	if got := CompareFiles(filepath.Join(dir, "expected"), filepath.Join(dir, "actual"), Lenient).Verdict; got != judge.Accepted {
		t.Errorf("verdict = %v, want Accepted", got)
	}
}

func TestCompareFiles_UnreadableFile_IsAJudgeError(t *testing.T) {
	dir := t.TempDir()
	write(t, filepath.Join(dir, "present"), "42\n")
	missing := filepath.Join(dir, "missing")
	cases := []struct{ expected, actual, message string }{
		{missing, filepath.Join(dir, "present"), "Cannot read the expected output"},
		{filepath.Join(dir, "present"), missing, "Cannot read the program output"},
	}
	for _, c := range cases {
		want := Outcome{judge.JudgeError, 0, c.message}
		if got := CompareFiles(c.expected, c.actual, Lenient); got != want {
			t.Errorf("got %+v, want %+v", got, want)
		}
	}
}

func TestInterpret_TestlibExitStatus_GivesTheVerdictAndTheRestAsMessage(t *testing.T) {
	cases := []struct {
		exit   int
		report string
		want   Outcome
	}{
		{0, "ok 3 numbers\n", Outcome{judge.Accepted, 1, "3 numbers"}},
		{1, "wrong answer 1st numbers differ", Outcome{judge.WrongAnswer, 0, "1st numbers differ"}},
		{2, "wrong output format Extra information", Outcome{judge.PresentationError, 0, "Extra information"}},
		{4, "wrong output format dirt", Outcome{judge.PresentationError, 0, "dirt"}},
		{8, "unexpected eof", Outcome{judge.WrongAnswer, 0, ""}},
	}
	for _, c := range cases {
		if got := Interpret(c.exit, c.report); got != c.want {
			t.Errorf("Interpret(%d, %q) = %+v, want %+v", c.exit, c.report, got, c.want)
		}
	}
}

func TestInterpret_CheckerThatGivesUpOrExitsStrangely_IsAJudgeError(t *testing.T) {
	cases := []struct {
		exit    int
		report  string
		message string
	}{
		{3, "FAIL the jury's answer is wrong", "The checker failed: the jury's answer is wrong"},
		{42, "", "The checker exited with unexpected status 42"},
		{7, "seven without points", "The checker reported points without a number"},
	}
	for _, c := range cases {
		want := Outcome{judge.JudgeError, 0, c.message}
		if got := Interpret(c.exit, c.report); got != want {
			t.Errorf("Interpret(%d, %q) = %+v, want %+v", c.exit, c.report, got, want)
		}
	}
}

func TestInterpret_Points_GiveAClampedPartialScore(t *testing.T) {
	cases := []struct {
		report string
		want   Outcome
	}{
		{"points 0.25 a quarter", Outcome{judge.WrongAnswer, 0.25, "a quarter"}},
		{"points 1", Outcome{judge.Accepted, 1, ""}},
		{"points 40", Outcome{judge.Accepted, 1, ""}},
		{"points -3", Outcome{judge.WrongAnswer, 0, ""}},
		{"points \t 0.5", Outcome{judge.WrongAnswer, 0.5, ""}},
		{"points 1e-999 too small", Outcome{judge.WrongAnswer, 0, "too small"}},
	}
	for _, c := range cases {
		if got := Interpret(7, c.report); got != c.want {
			t.Errorf("Interpret(7, %q) = %+v, want %+v", c.report, got, c.want)
		}
	}
}

func TestInterpret_PointsWithoutANumber_IsAJudgeError(t *testing.T) {
	for _, report := range []string{"points many", "points nan", "points inf", "points 1e999"} {
		want := Outcome{judge.JudgeError, 0, "The checker reported points without a number"}
		if got := Interpret(7, report); got != want {
			t.Errorf("Interpret(7, %q) = %+v, want %+v", report, got, want)
		}
	}
}

func TestInterpret_PartiallyCorrect_ScoresNOutOf200WhateverTheExitStatus(t *testing.T) {
	cases := []struct {
		exit   int
		report string
		want   Outcome
	}{
		{100, "partially correct (100) halfway", Outcome{judge.WrongAnswer, 0.5, "halfway"}},
		{200, "partially correct (200)", Outcome{judge.Accepted, 1, ""}},
	}
	for _, c := range cases {
		if got := Interpret(c.exit, c.report); got != c.want {
			t.Errorf("Interpret(%d, %q) = %+v, want %+v", c.exit, c.report, got, c.want)
		}
	}
}

func TestInterpret_MalformedPartialScore_IsAJudgeError(t *testing.T) {
	want := Outcome{judge.JudgeError, 0, "The checker reported a malformed partial score"}
	if got := Interpret(1, "partially correct (oops"); got != want {
		t.Errorf("got %+v, want %+v", got, want)
	}
}

func TestInterpret_LabelGluedToAWord_IsPartOfTheMessage(t *testing.T) {
	if got := Interpret(0, "okay then").Message; got != "okay then" {
		t.Errorf("message = %q, want %q", got, "okay then")
	}
}

func write(t *testing.T, path, content string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}
