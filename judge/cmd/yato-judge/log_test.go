package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/cnrkuo/yato-judge/judge/internal/judge"
	"github.com/cnrkuo/yato-judge/judge/internal/logfile"
)

// A run that fails after the configuration loads leaves its reason in the
// file and on stderr.
func TestRun_StartupFailure_IsInTheLogFileAndOnStderr(t *testing.T) {
	dir := t.TempDir()
	blocker := filepath.Join(dir, "file")
	if err := os.WriteFile(blocker, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	config := filepath.Join(dir, "judge.json")
	if err := os.WriteFile(config, fmt.Appendf(nil, `{"token": "t", "log_dir": %q, "work_dir": %q}`,
		filepath.Join(dir, "logs"), filepath.Join(blocker, "work")), 0o644); err != nil {
		t.Fatal(err)
	}
	var status int
	stderr := logged(t, func() { status = run([]string{"--config", config}, func(string) string { return "" }) })
	file, _ := os.ReadFile(filepath.Join(dir, "logs", logfile.Name))
	if status != 1 || !strings.Contains(stderr, "[FATAL]") || string(file) != stderr {
		t.Errorf("status %d, stderr %q, file %q", status, stderr, file)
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

// A crash after a rotation still reaches the current file. The panic needs a
// process of its own.
func TestAttachLog_Panic_IsWrittenToTheCurrentLogFile(t *testing.T) {
	if dir := os.Getenv("YATO_TEST_PANIC_DIR"); dir != "" {
		attachLog(dir, 40)
		judge.Log("INFO", "first line")
		judge.Log("INFO", "second line")
		go func() { panic("boom") }()
		select {}
	}
	dir := t.TempDir()
	child := exec.Command(os.Args[0], "-test.run=^TestAttachLog_Panic_IsWrittenToTheCurrentLogFile$")
	child.Env = append(os.Environ(), "YATO_TEST_PANIC_DIR="+dir)
	if err := child.Run(); err == nil {
		t.Fatal("the child did not crash")
	}
	file, _ := os.ReadFile(filepath.Join(dir, logfile.Name))
	if !strings.Contains(string(file), "panic: boom") {
		t.Errorf("log file:\n%s", file)
	}
}
