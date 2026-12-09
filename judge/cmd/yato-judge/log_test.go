package main

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"github.com/cnrkuo/yato-judge/judge/internal/judge"
	"github.com/cnrkuo/yato-judge/judge/internal/logfile"
)

// A run that fails right after the configuration loads is enough: no jail needed.
func TestRun_WithALogDir_WritesThereWhatGoesToStderr(t *testing.T) {
	dir := t.TempDir()
	blocker := filepath.Join(dir, "file")
	if err := os.WriteFile(blocker, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	config := filepath.Join(dir, "judge.json")
	if err := os.WriteFile(config, fmt.Appendf(nil, `{"token": "t", "log_dir": %q, "work_dir": %q, "cache_dir": %q}`,
		filepath.Join(dir, "logs"), filepath.Join(blocker, "work"), filepath.Join(dir, "cache")), 0o644); err != nil {
		t.Fatal(err)
	}
	stderr := logged(t, func() { run([]string{"--config", config}, func(string) string { return "" }) })
	file, _ := os.ReadFile(filepath.Join(dir, "logs", logfile.Name))
	if stderr == "" || string(file) != stderr {
		t.Errorf("stderr %q, file %q", stderr, file)
	}
}

func TestAttachLog_NoDirectory_LeavesLoggingAsItWas(t *testing.T) {
	before := judge.LogOutput
	detach := attachLog("", 100)
	if judge.LogOutput != before {
		t.Error("the log output changed")
	}
	detach()
}

func TestAttachLog_Detach_RestoresTheOutput(t *testing.T) {
	before := judge.LogOutput
	attachLog(t.TempDir(), 100)()
	if judge.LogOutput != before {
		t.Error("the log output was not restored")
	}
}

type brokenWriter struct{}

func (brokenWriter) Write([]byte) (int, error) { return 0, errors.New("input/output error") }

func TestAttachLog_StderrThatFails_StillWritesTheFile(t *testing.T) {
	before := judge.LogOutput
	judge.LogOutput = brokenWriter{}
	defer func() { judge.LogOutput = before }()
	dir := t.TempDir()
	detach := attachLog(dir, 100)
	judge.Log("INFO", "kept")
	detach()
	if file, _ := os.ReadFile(filepath.Join(dir, logfile.Name)); !strings.Contains(string(file), "kept") {
		t.Errorf("log file %q", file)
	}
}

// crashDirEnv makes the test binary a judge that logs to that directory and
// panics: a panic needs a process of its own.
const (
	crashDirEnv   = "YATO_TEST_PANIC_DIR"
	crashLinesEnv = "YATO_TEST_PANIC_LINES"
)

// logOfACrash is the current log file after a judge logged lines and crashed.
// The calling test is also what the crashing process runs.
func logOfACrash(t *testing.T, lines int) string {
	t.Helper()
	if dir := os.Getenv(crashDirEnv); dir != "" {
		attachLog(dir, 40)
		count, _ := strconv.Atoi(os.Getenv(crashLinesEnv))
		for range count {
			judge.Log("INFO", "a line")
		}
		go func() { panic("boom") }()
		select {}
	}
	dir := t.TempDir()
	child := exec.Command(os.Args[0], "-test.run=^"+t.Name()+"$")
	child.Env = append(os.Environ(), crashDirEnv+"="+dir, crashLinesEnv+"="+strconv.Itoa(lines))
	if err := child.Run(); err == nil {
		t.Fatal("the child did not crash")
	}
	file, _ := os.ReadFile(filepath.Join(dir, logfile.Name))
	return string(file)
}

func TestAttachLog_PanicBeforeAnyLine_IsWrittenToTheLogFile(t *testing.T) {
	if file := logOfACrash(t, 0); !strings.Contains(file, "panic: boom") {
		t.Errorf("log file:\n%s", file)
	}
}

// Every line of 40 bytes or so rotates, so the second one starts a new file.
func TestAttachLog_PanicAfterARotation_IsWrittenToTheCurrentFile(t *testing.T) {
	if file := logOfACrash(t, 2); !strings.Contains(file, "panic: boom") {
		t.Errorf("log file:\n%s", file)
	}
}
