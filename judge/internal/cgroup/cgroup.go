// Package cgroup prepares the judge's memory cgroup (cgroup v2), in which
// nsjail creates one child cgroup per jail (NSJAIL.<pid>), sets its memory
// limit and removes it when the jail ends.
package cgroup

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"syscall"
	"time"
)

// MemoryCgroup is a memory cgroup this judge owns.
type MemoryCgroup struct {
	// Path is the judge's cgroup directory: <cgroup fs>/yato-judge/<instance>.
	Path string
	// LimitsSwap says whether swap can be limited too (memory.swap.max).
	LimitsSwap bool
}

const (
	// judgesDir, under the cgroup root, holds every judge on the host.
	judgesDir = "yato-judge"
	// daemonDir is where the judge moves itself when its own cgroup must stay empty.
	daemonDir = "daemon"
	// Removing a jail's cgroup is retried this often, this far apart, while its processes exit.
	removeAttempts = 50
	removeRetry    = 20 * time.Millisecond
	cgroup2Magic   = 0x63677270
)

// Prepare prepares this judge's memory cgroup under the cgroup v2 filesystem
// at root. It needs write access there: root, or a subtree delegated to the
// judge's uid (the container entrypoint does that). On the way down it
// enables the memory controller. instance names this judge's directory and
// must be unique among the judges sharing the host. The error says, in words
// an operator can act on, why there is no cgroup.
func Prepare(root, instance string) (*MemoryCgroup, error) {
	var info syscall.Statfs_t
	if err := syscall.Statfs(root, &info); err != nil || info.Type != cgroup2Magic {
		return nil, fmt.Errorf("no cgroup v2 filesystem at %s", root)
	}
	controllers, _ := os.ReadFile(filepath.Join(root, "cgroup.controllers"))
	if !hasWord(string(controllers), "memory") {
		return nil, fmt.Errorf("the memory controller is not available in %s", root)
	}
	judges := filepath.Join(root, judgesDir)
	path := filepath.Join(judges, instance)
	for _, step := range [][2]string{{root, judges}, {judges, path}} {
		parent, child := step[0], step[1]
		if err := os.Mkdir(child, 0o755); err != nil && !errors.Is(err, os.ErrExist) {
			return nil, cannotCreate(child, err)
		}
		if err := enableMemoryForChildren(parent); err != nil {
			return nil, err
		}
	}
	// Each jail's own cgroup is created below path.
	if err := enableMemoryForChildren(path); err != nil {
		return nil, err
	}
	_, swap := os.Stat(filepath.Join(path, "memory.swap.max"))
	return &MemoryCgroup{Path: path, LimitsSwap: swap == nil}, nil
}

func hasWord(text, word string) bool {
	return slices.Contains(strings.Fields(text), word)
}

func cannotCreate(dir string, err error) error {
	if errors.Is(err, syscall.EROFS) {
		return errors.New("the cgroup filesystem is read-only (in Docker, give the container CAP_SYS_ADMIN, " +
			"as compose.prod.yaml does, so its entrypoint can remount it read-write)")
	}
	return fmt.Errorf("cannot create %s: %w", dir, err)
}

// writeControl writes value to a cgroup control file.
func writeControl(file, value string) error {
	f, err := os.OpenFile(file, os.O_WRONLY, 0)
	if err != nil {
		return err
	}
	_, err = f.WriteString(value)
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	return err
}

// enableMemoryForChildren lets parent's children use the memory controller.
// cgroup v2 allows a controller in a cgroup only if its parent enables it for
// its children, and a cgroup that does so may not contain processes itself
// ("no internal processes"). When the parent is the judge's own cgroup (a
// container's namespaced root), the judge first moves itself into a child.
func enableMemoryForChildren(parent string) error {
	enabled, _ := os.ReadFile(filepath.Join(parent, "cgroup.subtree_control"))
	if hasWord(string(enabled), "memory") {
		return nil
	}
	control := filepath.Join(parent, "cgroup.subtree_control")
	err := writeControl(control, "+memory")
	if errors.Is(err, syscall.EBUSY) {
		daemon := filepath.Join(parent, daemonDir)
		_ = os.Mkdir(daemon, 0o755)
		if writeControl(filepath.Join(daemon, "cgroup.procs"), strconv.Itoa(os.Getpid())) == nil {
			err = writeControl(control, "+memory")
		}
	}
	if err != nil {
		return fmt.Errorf("cannot enable the memory controller in %s: %w", parent, errors.Unwrap(err))
	}
	return nil
}

// DefaultInstanceName is a name for this judge that is unique on this host:
// <hostname>-<pid>, made safe as a directory name.
func DefaultInstanceName() string {
	host, err := os.Hostname()
	if err != nil || host == "" {
		host = "judge"
	}
	safe := strings.Map(func(r rune) rune {
		if r < 0x80 && (r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '-' || r == '.') {
			return r
		}
		return '_'
	}, host)
	return safe + "-" + strconv.Itoa(os.Getpid())
}

// RemoveJailCgroups removes the per-jail cgroups (NSJAIL.*) nsjail left
// behind, which happens only when it was killed. It waits briefly for the
// jail's processes to finish exiting; failures are ignored.
func RemoveJailCgroups(cgroup *MemoryCgroup) {
	entries, _ := os.ReadDir(cgroup.Path)
	for _, entry := range entries {
		if !entry.IsDir() || !strings.HasPrefix(entry.Name(), "NSJAIL.") {
			continue
		}
		// rmdir fails with EBUSY until the last of the jail's processes is gone.
		dir := filepath.Join(cgroup.Path, entry.Name())
		for attempt := 0; attempt < removeAttempts; attempt++ {
			if err := syscall.Rmdir(dir); !errors.Is(err, syscall.EBUSY) {
				break
			}
			time.Sleep(removeRetry)
		}
	}
}

// Release removes the judge's cgroup directory, with any jail cgroups left
// in it; failures are ignored.
func Release(cgroup *MemoryCgroup) {
	RemoveJailCgroups(cgroup)
	_ = syscall.Rmdir(cgroup.Path)
}
