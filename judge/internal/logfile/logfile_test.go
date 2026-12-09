package logfile

import (
	"fmt"
	"os"
	"os/signal"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"syscall"
	"testing"
)

// writer is a Writer on dir that must not run into trouble.
func writer(t *testing.T, dir string, max int64) *Writer {
	t.Helper()
	w := &Writer{Dir: dir, MaxBytes: max, Warn: func(err error) { t.Errorf("warned: %v", err) }}
	t.Cleanup(func() { w.Close() })
	return w
}

func say(w *Writer, line string) { w.Write([]byte(line + "\n")) }

func content(t *testing.T, dir, name string) string {
	t.Helper()
	data, err := os.ReadFile(filepath.Join(dir, name))
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}

func mode(t *testing.T, path string) os.FileMode {
	t.Helper()
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	return info.Mode().Perm()
}

func absent(t *testing.T, dir, name string) {
	t.Helper()
	if _, err := os.Stat(filepath.Join(dir, name)); !os.IsNotExist(err) {
		t.Errorf("%s exists (%v)", name, err)
	}
}

func TestWrite_NewDirectory_IsReadableByAllWhateverTheUmask(t *testing.T) {
	old := syscall.Umask(0o077)
	defer syscall.Umask(old)
	dir := filepath.Join(t.TempDir(), "logs")
	say(writer(t, dir, 100), "one")
	if d, f := mode(t, dir), mode(t, filepath.Join(dir, Name)); d != 0o755 || f != 0o644 {
		t.Errorf("modes %o and %o, want 755 and 644", d, f)
	}
}

func TestWrite_ExistingDirectory_KeepsItsMode(t *testing.T) {
	dir := t.TempDir()
	if err := os.Chmod(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	say(writer(t, dir, 100), "one")
	if got := mode(t, dir); got != 0o700 {
		t.Errorf("mode %o, want 700", got)
	}
}

func TestWrite_FileFromAnEarlierRun_IsAppendedTo(t *testing.T) {
	dir := t.TempDir()
	earlier := writer(t, dir, 100)
	say(earlier, "one")
	earlier.Close()
	say(writer(t, dir, 100), "two")
	if got := content(t, dir, Name); got != "one\ntwo\n" {
		t.Errorf("content %q", got)
	}
}

func TestWrite_LineThatWouldPassTheLimit_StartsANewFile(t *testing.T) {
	dir := t.TempDir()
	w := writer(t, dir, 12)
	say(w, "aaaaa")
	say(w, "bbbbb")
	say(w, "ccccc")
	if old, now := content(t, dir, Name+".1"), content(t, dir, Name); old != "aaaaa\nbbbbb\n" || now != "ccccc\n" {
		t.Errorf(".1 %q, current %q", old, now)
	}
}

func TestWrite_ManyRotations_KeepsFiveFiles(t *testing.T) {
	dir := t.TempDir()
	w := writer(t, dir, 2)
	for i := range 7 {
		say(w, fmt.Sprint(i))
	}
	if got := content(t, dir, Name+".4"); got != "2\n" {
		t.Errorf("the oldest file holds %q, want the third line", got)
	}
	absent(t, dir, Name+".5")
}

func TestWrite_LineLongerThanTheLimit_IsWrittenWhole(t *testing.T) {
	dir := t.TempDir()
	say(writer(t, dir, 4), "abcdefgh")
	if got := content(t, dir, Name); got != "abcdefgh\n" {
		t.Errorf("content %q", got)
	}
	absent(t, dir, Name+".1")
}

func TestWrite_RotationByAnotherWriter_IsFollowed(t *testing.T) {
	dir := t.TempDir()
	a, b := writer(t, dir, 12), writer(t, dir, 12)
	say(a, "aaaaa")
	say(b, "bbbbb")
	say(a, "ccccc")
	say(b, "ddddd")
	if old, now := content(t, dir, Name+".1"), content(t, dir, Name); old != "aaaaa\nbbbbb\n" || now != "ccccc\nddddd\n" {
		t.Errorf(".1 %q, current %q", old, now)
	}
	absent(t, dir, Name+".2")
}

func TestWrite_WritersAtOnce_LoseAndSplitNoLine(t *testing.T) {
	dir := t.TempDir()
	var want []string
	var group sync.WaitGroup
	for _, id := range []string{"a", "b"} {
		w := writer(t, dir, 1000)
		var lines []string
		for i := range 200 {
			lines = append(lines, fmt.Sprintf("%s%08d", id, i))
		}
		want = append(want, lines...)
		group.Add(1)
		go func() {
			defer group.Done()
			for _, line := range lines {
				say(w, line)
			}
		}()
	}
	group.Wait()
	var got []string
	// 4000 bytes fill four files exactly: none has been dropped.
	for _, name := range []string{Name, Name + ".1", Name + ".2", Name + ".3"} {
		got = append(got, strings.Fields(content(t, dir, name))...)
	}
	slices.Sort(got)
	slices.Sort(want)
	if !slices.Equal(got, want) {
		t.Errorf("%d lines kept, want the %d written", len(got), len(want))
	}
}

func TestWrite_FileRemovedWhileRunning_IsRecreated(t *testing.T) {
	dir := t.TempDir()
	w := writer(t, dir, 100)
	say(w, "one")
	if err := os.Remove(filepath.Join(dir, Name)); err != nil {
		t.Fatal(err)
	}
	say(w, "two")
	if got := content(t, dir, Name); got != "two\n" {
		t.Errorf("content %q", got)
	}
}

// blocked is a log directory that cannot be made, below a regular file (the
// tests may run as root, which ignores permission bits).
func blocked(t *testing.T) (dir, blocker string) {
	t.Helper()
	blocker = filepath.Join(t.TempDir(), "file")
	if err := os.WriteFile(blocker, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	return filepath.Join(blocker, "logs"), blocker
}

func TestWrite_UnusableDirectory_ReportsSuccess(t *testing.T) {
	dir, _ := blocked(t)
	w := &Writer{Dir: dir, MaxBytes: 100, Warn: func(error) {}}
	if n, err := w.Write([]byte("one\n")); n != 4 || err != nil {
		t.Errorf("Write = %d, %v; want 4, nil", n, err)
	}
}

func TestWrite_UnusableDirectory_WarnsOnlyOnce(t *testing.T) {
	dir, _ := blocked(t)
	warnings := 0
	w := &Writer{Dir: dir, MaxBytes: 100, Warn: func(error) { warnings++ }}
	say(w, "one")
	say(w, "two")
	if warnings != 1 {
		t.Errorf("%d warnings, want 1", warnings)
	}
}

func TestWrite_DirectoryThatBecomesUsable_IsWrittenAgain(t *testing.T) {
	dir, blocker := blocked(t)
	w := &Writer{Dir: dir, MaxBytes: 100, Warn: func(error) {}}
	t.Cleanup(func() { w.Close() })
	say(w, "lost")
	if err := os.Remove(blocker); err != nil {
		t.Fatal(err)
	}
	say(w, "back")
	if got := content(t, dir, Name); got != "back\n" {
		t.Errorf("content %q", got)
	}
}

// A disk that fills up mid-line takes part of it; a file size limit does the same.
func TestWrite_LineThatOnlyPartlyFits_LeavesNoPieceBehind(t *testing.T) {
	signal.Ignore(syscall.SIGXFSZ)
	defer signal.Reset(syscall.SIGXFSZ)
	var unlimited syscall.Rlimit
	if err := syscall.Getrlimit(syscall.RLIMIT_FSIZE, &unlimited); err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	w := &Writer{Dir: dir, MaxBytes: 100, Warn: func(error) {}}
	t.Cleanup(func() { w.Close() })
	say(w, "one")
	if err := syscall.Setrlimit(syscall.RLIMIT_FSIZE, &syscall.Rlimit{Cur: 7, Max: unlimited.Max}); err != nil {
		t.Fatal(err)
	}
	say(w, "truncated")
	if err := syscall.Setrlimit(syscall.RLIMIT_FSIZE, &unlimited); err != nil {
		t.Fatal(err)
	}
	say(w, "two")
	if got := content(t, dir, Name); got != "one\ntwo\n" {
		t.Errorf("content %q", got)
	}
}

func TestWrite_Opened_IsCalledForEveryNewFile(t *testing.T) {
	dir := t.TempDir()
	w := writer(t, dir, 6)
	var opened []string
	w.Opened = func(f *os.File) { opened = append(opened, f.Name()) }
	say(w, "aaaaa")
	say(w, "bbbbb")
	if len(opened) != 2 {
		t.Errorf("opened %v, want 2 files", opened)
	}
}
