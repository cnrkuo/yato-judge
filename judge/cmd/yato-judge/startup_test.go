package main

// Start-up against real jails (see jailtest).

import (
	"os"
	"strings"
	"testing"

	"github.com/cnrkuo/yato-judge/judge/internal/cgroup"
	"github.com/cnrkuo/yato-judge/judge/internal/config"
	"github.com/cnrkuo/yato-judge/judge/internal/jailtest"
	"github.com/cnrkuo/yato-judge/judge/internal/sandbox"
)

func TestMain(m *testing.M) {
	// A process that is about to crash must have nothing for jailtest to clean up.
	if os.Getenv(crashDirEnv) != "" {
		os.Exit(m.Run())
	}
	os.Exit(jailtest.Main(m))
}

// startupConfig is the judge's configuration for one test, with the jail
// settings the tests run with.
func startupConfig(t *testing.T) config.Config {
	t.Helper()
	settings := jailtest.Settings(t)
	cfg, err := config.Load("", func(name string) string {
		if name == "YATO_JUDGE_TOKEN" {
			return "unused"
		}
		return ""
	})
	if err != nil {
		t.Fatal(err)
	}
	cfg.WorkDir, cfg.NsjailPath, cfg.InitPath = jailtest.Dir(t), settings.Nsjail, settings.Init
	cfg.CgroupRoot = jailtest.CgroupRoot()
	return cfg
}

// testInstance is the judge these tests start: not the one jailtest
// prepared for the other jail tests, which releasing it would take away.
const testInstance = "startup-test"

func TestConfigureSandbox_WithoutAMemoryCgroup_RunsOnRlimits(t *testing.T) {
	cfg := startupConfig(t)
	cfg.MemoryCgroup = false
	box, memory, err := configureSandbox(cfg, testInstance)
	if err != nil || box == nil || memory != nil {
		t.Errorf("sandbox %v, cgroup %v, error %v", box, memory, err)
	}
}

func TestConfigureSandbox_CgroupThatCannotBePrepared_FallsBackToRlimits(t *testing.T) {
	cfg := startupConfig(t)
	cfg.CgroupRoot = t.TempDir() // not a cgroup filesystem
	box, memory, err := configureSandbox(cfg, testInstance)
	if err != nil || box == nil || memory != nil {
		t.Errorf("sandbox %v, cgroup %v, error %v", box, memory, err)
	}
}

func TestConfigureSandbox_WritableCgroup_IsUsedAndReleasable(t *testing.T) {
	cfg := startupConfig(t)
	if _, err := os.Stat(cfg.CgroupRoot + "/cgroup.subtree_control"); err != nil || jailtest.Settings(t).MemoryCgroup == nil {
		t.Skip("no writable cgroup v2 with the memory controller")
	}
	_, memory, err := configureSandbox(cfg, testInstance)
	if err != nil || memory == nil {
		t.Fatalf("cgroup %v, error %v", memory, err)
	}
	cgroup.Release(memory)
	if _, err := os.Stat(memory.Path); !os.IsNotExist(err) {
		t.Errorf("%s still there after release", memory.Path)
	}
}

func TestConfigureSandbox_JailsThatCannotRun_AreAnError(t *testing.T) {
	cfg := startupConfig(t)
	cfg.InitPath = "/no/such/yato-init"
	if _, _, err := configureSandbox(cfg, testInstance); err == nil || !strings.Contains(err.Error(), "yato-init") {
		t.Errorf("error = %v", err)
	}
}

func TestProbe_AnotherJudgeProbingTheSameWorkDir_IsLeftAlone(t *testing.T) {
	cfg := startupConfig(t)
	theirs := cfg.WorkDir + "/.probe/probe"
	if err := os.MkdirAll(cfg.WorkDir+"/.probe", 0o755); err != nil {
		t.Fatal(err)
	}
	jailtest.WriteFile(t, theirs, "ok\n")
	if err := probe(sandbox.New(jailtest.Settings(t)), cfg.WorkDir); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(theirs); err != nil {
		t.Errorf("the other judge's probe: %v", err)
	}
}
