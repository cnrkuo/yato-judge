package cgroup

import (
	"errors"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"testing"
)

func TestDefaultInstanceName_IsUniquePerProcessAndSafeAsADirectoryName(t *testing.T) {
	name := DefaultInstanceName()
	if !strings.HasSuffix(name, "-"+strconv.Itoa(os.Getpid())) || strings.Contains(name, "/") {
		t.Errorf("instance name %q", name)
	}
}

func TestPrepare_WithoutACgroupFilesystem_SaysWhy(t *testing.T) {
	_, err := Prepare(t.TempDir(), "test")
	if err == nil || !strings.Contains(err.Error(), "no cgroup v2 filesystem") {
		t.Errorf("error = %v", err)
	}
}

func TestRemoveJailCgroups_RemovesOnlyNsjailsDirectories(t *testing.T) {
	dir := t.TempDir()
	for _, name := range []string{"NSJAIL.41", "NSJAIL.42", "daemon"} {
		if err := os.Mkdir(filepath.Join(dir, name), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	RemoveJailCgroups(&MemoryCgroup{Path: dir})
	entries, _ := os.ReadDir(dir)
	if len(entries) != 1 || entries[0].Name() != "daemon" {
		t.Errorf("left %v, want only daemon", entries)
	}
}

func TestRelease_RemovesTheJudgesCgroup(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "judge-1")
	if err := os.MkdirAll(filepath.Join(dir, "NSJAIL.41"), 0o755); err != nil {
		t.Fatal(err)
	}
	Release(&MemoryCgroup{Path: dir})
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Errorf("%s still there (%v)", dir, err)
	}
}

// cgroupRoot is where a memory cgroup can be prepared: YATO_CGROUP_ROOT, as
// the container entrypoint delegates it, else the system's.
func cgroupRoot() string {
	if root := os.Getenv("YATO_CGROUP_ROOT"); root != "" {
		return root
	}
	return "/sys/fs/cgroup"
}

func TestPrepare_WritableCgroupV2_CreatesTheJudgesCgroup(t *testing.T) {
	cgroup, err := Prepare(cgroupRoot(), "test-"+strconv.Itoa(os.Getpid()))
	if err != nil {
		t.Skipf("no writable cgroup v2 with the memory controller: %v", err)
	}
	defer Release(cgroup)
	controllers, _ := os.ReadFile(filepath.Join(cgroup.Path, "cgroup.subtree_control"))
	if !strings.Contains(cgroup.Path, "/yato-judge/test-") || !strings.Contains(string(controllers), "memory") {
		t.Errorf("path %s, subtree_control %q", cgroup.Path, controllers)
	}
}

func TestCannotCreate_ReadOnlyCgroupFilesystem_SaysHowToMakeItWritable(t *testing.T) {
	err := cannotCreate("/sys/fs/cgroup/yato-judge", &os.PathError{Op: "mkdir", Path: "/sys/fs/cgroup/yato-judge", Err: syscall.EROFS})
	if err == nil || !strings.Contains(err.Error(), "read-only") || !strings.Contains(err.Error(), "CAP_SYS_ADMIN") {
		t.Errorf("error = %v", err)
	}
}

func TestCannotCreate_OtherFailure_NamesTheDirectoryAndTheCause(t *testing.T) {
	cause := &os.PathError{Op: "mkdir", Path: "/sys/fs/cgroup/yato-judge", Err: syscall.EACCES}
	err := cannotCreate("/sys/fs/cgroup/yato-judge", cause)
	if err == nil || !strings.Contains(err.Error(), "cannot create /sys/fs/cgroup/yato-judge") || !errors.Is(err, syscall.EACCES) {
		t.Errorf("error = %v", err)
	}
}
