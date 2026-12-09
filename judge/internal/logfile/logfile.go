// Package logfile keeps the judge's log in a file that is rotated by size.
package logfile

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sync"
	"syscall"
)

const (
	// Name is the current log file; older ones are Name.1, the newest, to Name.4.
	Name = "judge.log"
	// MaxBytes is the size a file is rotated before it would pass.
	MaxBytes int64 = 10 << 20
	// Kept is how many older files are kept.
	Kept = 4
)

// Writer appends lines, one per Write, to Dir/judge.log. It is safe for
// concurrent use, and for several processes sharing Dir. A line that cannot
// be written is dropped: logging never fails its caller, and the next line
// tries again.
type Writer struct {
	Dir      string
	MaxBytes int64
	// Warn is called for the first failure only.
	Warn func(error)
	// Opened, when set, is called each time a file is opened.
	Opened func(*os.File)

	mu     sync.Mutex
	file   *os.File
	warned bool
}

// Write appends p and always reports success.
func (w *Writer) Write(p []byte) (int, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if err := w.append(p); err != nil && !w.warned {
		w.warned = true
		w.Warn(err)
	}
	return len(p), nil
}

// Close closes the current file; a later Write opens it again.
func (w *Writer) Close() error {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.close()
}

func (w *Writer) close() error {
	if w.file == nil {
		return nil
	}
	err := w.file.Close()
	w.file = nil
	return err
}

func (w *Writer) path() string { return filepath.Join(w.Dir, Name) }

func (w *Writer) append(p []byte) error {
	if err := makeDir(w.Dir); err != nil {
		return err
	}
	// Held for the whole line, so that processes sharing Dir rotate in turn.
	// Closing the file releases the lock.
	lock, err := os.OpenFile(w.path()+".lock", os.O_CREATE|os.O_RDWR, 0o644)
	if err != nil {
		return err
	}
	defer lock.Close()
	if err := syscall.Flock(int(lock.Fd()), syscall.LOCK_EX); err != nil {
		return fmt.Errorf("cannot lock %s: %w", lock.Name(), err)
	}
	if err := w.reopen(); err != nil {
		return err
	}
	info, err := w.file.Stat()
	if err != nil {
		return err
	}
	if info.Size() > 0 && info.Size()+int64(len(p)) > w.MaxBytes {
		if err := w.rotate(); err != nil {
			return err
		}
		if info, err = w.file.Stat(); err != nil {
			return err
		}
	}
	if _, err := w.file.Write(p); err != nil {
		// A full disk may have taken part of the line, which the next one
		// would be glued to.
		w.file.Truncate(info.Size())
		return err
	}
	return nil
}

// makeDir creates dir if it is missing, readable by all whatever the umask.
// A directory that exists is left as it is.
func makeDir(dir string) error {
	if info, err := os.Stat(dir); err == nil && info.IsDir() {
		return nil
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	return os.Chmod(dir, 0o755)
}

// reopen makes w.file the file now at the log's path: another process may
// have rotated it away, or someone removed it.
func (w *Writer) reopen() error {
	if w.file != nil {
		open, openErr := w.file.Stat()
		named, namedErr := os.Stat(w.path())
		if openErr == nil && namedErr == nil && os.SameFile(open, named) {
			return nil
		}
		w.close()
	}
	file, err := os.OpenFile(w.path(), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	if err := file.Chmod(0o644); err != nil {
		file.Close()
		return err
	}
	w.file = file
	if w.Opened != nil {
		w.Opened(file)
	}
	return nil
}

// rotate moves every file one number up, dropping the oldest, and opens a new one.
func (w *Writer) rotate() error {
	older := func(n int) string {
		if n == 0 {
			return w.path()
		}
		return fmt.Sprintf("%s.%d", w.path(), n)
	}
	for n := Kept - 1; n >= 0; n-- {
		if err := os.Rename(older(n), older(n+1)); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
	}
	w.close()
	return w.reopen()
}
