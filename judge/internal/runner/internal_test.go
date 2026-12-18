package runner

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/cnrkuo/yato-judge/judge/internal/judge"
	"github.com/cnrkuo/yato-judge/judge/internal/sandbox"
)

func TestPlace_ExecutableCopiedAcrossFilesystems_StaysExecutable(t *testing.T) {
	// tmpfs and the test's temporary directory: no hard link between them.
	cache, err := os.MkdirTemp("/dev/shm", "yato-place-")
	if err != nil {
		t.Skip("no /dev/shm")
	}
	t.Cleanup(func() { os.RemoveAll(cache) })
	source, target := filepath.Join(cache, "checker"), filepath.Join(t.TempDir(), "checker")
	if err := os.WriteFile(source, []byte("#!/bin/sh\n"), 0o755); err != nil { // as the cache keeps checkers
		t.Fatal(err)
	}
	if os.Link(source, target) == nil {
		t.Skip("/dev/shm and the temporary directory are one filesystem")
	}
	if err := place(source, target); err != nil {
		t.Fatal(err)
	}
	if info, err := os.Stat(target); err != nil || info.Mode().Perm()&0o111 != 0o111 {
		t.Errorf("copy has mode %v (%v); want executable by everyone", info.Mode(), err)
	}
}

func TestReadOutput_HugeCompilerOutput_KeepsOnlyItsStart(t *testing.T) {
	path := filepath.Join(t.TempDir(), "log")
	huge := strings.Repeat("error: x\n", 100_000) // 900 kB
	if err := os.WriteFile(path, []byte(huge), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := readOutput(path); len(got) != 32*1024 || !strings.HasPrefix(huge, got) {
		t.Errorf("read %d bytes; want the first 32 KiB", len(got))
	}
}

func TestJavaHeapMb_LeavesTheJVMItsShare(t *testing.T) {
	for limitMb, want := range map[int64]int64{32: 16, 64: 16, 128: 80, 256: 208, 1024: 976} {
		if got := javaHeapMb(limitMb * 1024); got != want {
			t.Errorf("limit %d MB: heap %d MB, want %d", limitMb, got, want)
		}
	}
}

func TestProgramEnvironment_JavaLanguages_GetTheHeapOptions(t *testing.T) {
	const want = "JDK_JAVA_OPTIONS=-Xmx208m -XX:+ExitOnOutOfMemoryError -XX:+DisplayVMOutputToStderr -Xlog:disable"
	for _, language := range []string{"java", "java25"} {
		env := programEnvironment(language, 256*1024)
		if got := env[len(env)-1]; got != want {
			t.Errorf("%s: last env %q, want %q", language, got, want)
		}
	}
	if got := programEnvironment("py3", 256*1024); len(got) != len(environment) {
		t.Errorf("py3 got a heap option: %q", got)
	}
}

func TestProgramResult_ExitStatus3_IsAMemoryLimitOnlyInJava(t *testing.T) {
	run := sandbox.Result{Status: sandbox.Exited, ExitCode: 3, MemoryKb: 36000}
	for _, language := range []string{"java", "java25"} {
		if got := programResult(language, run, 262144); got.Status != sandbox.MemoryLimit || got.MemoryKb != 262144 {
			t.Errorf("%s: %+v", language, got)
		}
	}
	if got := programResult("py3", run, 262144); got != run {
		t.Errorf("py3: %+v", got)
	}
}

func TestCheckMainClass_JavaLanguages_RequireAMainClass(t *testing.T) {
	box := t.TempDir()
	for _, language := range []string{"java", "java25"} {
		failed := checkMainClass(language, box, nil)
		if failed == nil || failed.verdict != judge.CompileError || failed.message != javaNameHint {
			t.Errorf("%s: failure %+v, want compile error with hint", language, failed)
		}
	}
	if failed := checkMainClass("py3", box, nil); failed != nil {
		t.Errorf("py3: failure %+v, want none", failed)
	}
}
