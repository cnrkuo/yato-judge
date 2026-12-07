package runner

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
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
