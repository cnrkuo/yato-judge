// Package jailtest sets up the integration tests that run real jails: nsjail
// on PATH (or NSJAIL), yato-init (YATO_INIT, or where the image installs
// it), and a memory cgroup where one can be prepared (root, or a delegated
// subtree named by YATO_CGROUP_ROOT; YATO_TEST_CGROUP=0 turns it off).
// Without nsjail or the init, those tests are skipped, unless
// YATO_REQUIRE_JAIL=1 (the image's self-test) makes that a failure.
package jailtest

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"testing"

	"github.com/cnrkuo/yato-judge/judge/internal/cgroup"
	"github.com/cnrkuo/yato-judge/judge/internal/sandbox"
)

var (
	settings    sandbox.Settings
	unavailable error
	scratch     string
)

// Main runs a package's tests; call it from TestMain.
func Main(m *testing.M) int {
	var err error
	// Under /var/tmp, which every uid can traverse: nsjail mounts test
	// directories from inside a user namespace.
	if scratch, err = os.MkdirTemp("/var/tmp", "yato-judge-test-"); err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	defer os.RemoveAll(scratch)
	if err = os.Chmod(scratch, 0o711); err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}

	settings = sandbox.Settings{Nsjail: env("NSJAIL", "nsjail"), Init: env("YATO_INIT", "/usr/local/libexec/yato-judge/yato-init"),
		RunUID: 65534, RunGID: 65534}
	if _, err := exec.LookPath(settings.Nsjail); err != nil {
		unavailable = err
	} else if _, err := os.Stat(settings.Init); err != nil {
		unavailable = err
	}
	if unavailable != nil && os.Getenv("YATO_REQUIRE_JAIL") == "1" {
		fmt.Fprintf(os.Stderr, "[judge tests] jails cannot run: %v\n", unavailable)
		return 1
	}
	if unavailable == nil && os.Getenv("YATO_TEST_CGROUP") != "0" {
		memory, err := cgroup.Prepare(CgroupRoot(), cgroup.DefaultInstanceName())
		if err != nil {
			fmt.Printf("[judge tests] memory: rlimits only (%v)\n", err)
		} else {
			fmt.Println("[judge tests] memory: cgroup v2")
			settings.MemoryCgroup = memory
			defer cgroup.Release(memory)
		}
	}
	return m.Run()
}

func env(name, fallback string) string {
	if value := os.Getenv(name); value != "" {
		return value
	}
	return fallback
}

// Settings are the sandbox settings the tests run with; the test is skipped
// when jails cannot run here.
func Settings(t *testing.T) sandbox.Settings {
	t.Helper()
	if unavailable != nil {
		t.Skipf("needs nsjail and yato-init: %v", unavailable)
	}
	return settings
}

// CgroupRoot is where a memory cgroup can be prepared: YATO_CGROUP_ROOT when set, else /sys/fs/cgroup.
func CgroupRoot() string { return env("YATO_CGROUP_ROOT", "/sys/fs/cgroup") }

// Testlib is testlib.h for checker tests: YATO_TESTLIB, or where the image installs it.
func Testlib() string { return env("YATO_TESTLIB", "/usr/local/share/yato-judge/testlib.h") }

// Dir is a fresh directory for one test, world-writable because sandboxed
// programs run as another uid. It is removed with the scratch root.
func Dir(t *testing.T) string {
	t.Helper()
	dir, err := os.MkdirTemp(scratch, "test-")
	if err == nil {
		err = os.Chmod(dir, 0o777)
	}
	if err != nil {
		t.Fatal(err)
	}
	return dir
}

// WriteFile writes content to path.
func WriteFile(t *testing.T, path, content string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

// ReadFile is the content of path, or "" when it cannot be read.
func ReadFile(path string) string {
	data, _ := os.ReadFile(path)
	return string(data)
}

// Join is filepath.Join, for brevity in tests.
func Join(elem ...string) string { return filepath.Join(elem...) }
