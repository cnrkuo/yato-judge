package runner_test

import "testing"

// javaBench is a jailBench with a memory cgroup, without which the JVM cannot start.
func javaBench(t *testing.T) *bench {
	t.Helper()
	b := jailBench(t)
	if b.settings.MemoryCgroup == nil {
		t.Skip("Java needs a memory cgroup")
	}
	return b
}

func TestCheckToolchain_Java_Passes(t *testing.T) {
	if err := javaBench(t).runner().CheckToolchain("java"); err != nil {
		t.Error(err)
	}
}

func TestCheckToolchain_JavaWithoutAMemoryCgroup_Fails(t *testing.T) {
	b := jailBench(t)
	b.settings.MemoryCgroup = nil
	// The address-space limit that stands in for the cgroup is too small for a JVM.
	if err := b.runner().CheckToolchain("java"); err == nil {
		t.Error("Java passed the probe without a memory cgroup")
	}
}
