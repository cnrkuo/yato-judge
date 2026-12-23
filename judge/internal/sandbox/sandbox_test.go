package sandbox

import (
	"os"
	"slices"
	"strings"
	"syscall"
	"testing"

	"github.com/cnrkuo/yato-judge/judge/internal/cgroup"
)

var limits = Limits{CPUMs: 1500, WallMs: 4000, MemoryKb: 262144, OutputKb: 1025, MaxProcesses: 64, TmpKb: 16384}

func spec() RunSpec {
	return RunSpec{Argv: []string{"./main", "x"}, Env: []string{"PATH=/usr/bin"}, Cwd: "/work/box", Limits: limits}
}

func sandboxWith(memoryCgroup *cgroup.MemoryCgroup) *Sandbox {
	return New(Settings{Nsjail: "nsjail", Init: "/opt/yato-init", RunUID: 65534, RunGID: 65534, MemoryCgroup: memoryCgroup})
}

// values returns what follows each occurrence of flag in args.
func values(args []string, flag string) []string {
	var found []string
	for i := 0; i+1 < len(args); i++ {
		if args[i] == flag {
			found = append(found, args[i+1])
		}
	}
	return found
}

func value(t *testing.T, args []string, flag string) string {
	t.Helper()
	found := values(args, flag)
	if len(found) != 1 {
		t.Fatalf("%s given %d times in %q", flag, len(found), args)
	}
	return found[0]
}

func TestOpenStreams_GivenFiles_AreUsedInsteadOfPaths(t *testing.T) {
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	defer w.Close()
	spec := spec()
	// Paths that cannot be opened: were they used, openStreams would fail.
	spec.Stdin, spec.Stdout = "/nonexistent/stdin", "/nonexistent/stdout"
	spec.StdinFile, spec.StdoutFile = r, w
	files, err := openStreams(spec)
	if err != nil {
		defer r.Close()
		t.Fatalf("openStreams: %v", err)
	}
	defer closeAll(files[:])
	if files[0] != r || files[1] != w {
		t.Errorf("files = %v, want the given %v and %v", files, r, w)
	}
}

func TestArgs_Rlimits_AreDerivedFromTheLimits(t *testing.T) {
	args := sandboxWith(nil).args(spec(), 0, 0)
	got := []string{value(t, args, "--rlimit_cpu"), value(t, args, "--time_limit"), value(t, args, "--rlimit_fsize"),
		value(t, args, "--rlimit_nproc")}
	// CPU and wall clock: whole seconds, one more than the limit (backstops);
	// output: whole MiB, rounded up, and one more, so that output past the
	// limit is written and seen.
	if want := []string{"3", "5", "3", "64"}; !slices.Equal(got, want) {
		t.Errorf("cpu, time, fsize, nproc = %v, want %v", got, want)
	}
}

func TestArgs_WithoutAMemoryCgroup_BoundAddressSpaceLoosely(t *testing.T) {
	args := sandboxWith(nil).args(spec(), 0, 0)
	if got := value(t, args, "--rlimit_as"); got != "576" { // (2 × 256 + 64) MiB
		t.Errorf("--rlimit_as %s, want 576", got)
	}
	if slices.Contains(args, "--use_cgroupv2") {
		t.Errorf("cgroup arguments without a cgroup: %q", args)
	}
}

func TestArgs_WithAMemoryCgroup_LimitMemoryThereWithHeadroom(t *testing.T) {
	args := sandboxWith(&cgroup.MemoryCgroup{Path: "/cg/judge", LimitsSwap: true}).args(spec(), 0, 0)
	got := []string{value(t, args, "--rlimit_as"), value(t, args, "--cgroupv2_mount"), value(t, args, "--cgroup_mem_max"),
		value(t, args, "--cgroup_mem_swap_max")}
	// (memory 262144 + /tmp 16384 + headroom 32768) KiB in bytes.
	if want := []string{"inf", "/cg/judge", "318767104", "0"}; !slices.Equal(got, want) {
		t.Errorf("as, mount, mem max, swap max = %v, want %v", got, want)
	}
}

func TestArgs_CgroupWithoutSwapAccounting_DoesNotLimitSwap(t *testing.T) {
	args := sandboxWith(&cgroup.MemoryCgroup{Path: "/cg/judge"}).args(spec(), 0, 0)
	if slices.Contains(args, "--cgroup_mem_swap_max") {
		t.Errorf("swap limited: %q", args)
	}
}

func TestArgs_AsRoot_RunTheProgramAsTheConfiguredUser(t *testing.T) {
	args := sandboxWith(nil).args(spec(), 0, 0)
	if got := []string{value(t, args, "--user"), value(t, args, "--group")}; !slices.Equal(got, []string{"65534:65534:1", "65534:65534:1"}) {
		t.Errorf("user, group = %v", got)
	}
}

func TestArgs_AsAnotherUser_MapThatUserInsideTheJail(t *testing.T) {
	args := sandboxWith(nil).args(spec(), 10001, 10002)
	if got := []string{value(t, args, "--user"), value(t, args, "--group")}; !slices.Equal(got, []string{"1000:10001:1", "1000:10002:1"}) {
		t.Errorf("user, group = %v", got)
	}
}

func TestArgs_Box_IsReadOnlyOnlyWhenAsked(t *testing.T) {
	writable, readonly := spec(), spec()
	readonly.ReadonlyCwd = true
	got := []string{
		strings.Join(values(sandboxWith(nil).args(writable, 0, 0), "--bindmount"), ","),
		strings.Join(values(sandboxWith(nil).args(readonly, 0, 0), "--bindmount"), ","),
	}
	if want := []string{"/dev/null,/work/box:/box", "/dev/null"}; !slices.Equal(got, want) {
		t.Errorf("read-write mounts %v, want %v", got, want)
	}
}

func TestArgs_PrivateTmp_HasTheTmpLimitsSize(t *testing.T) {
	if got := value(t, sandboxWith(nil).args(spec(), 0, 0), "--mount"); got != "none:/tmp:tmpfs:size=16777216" {
		t.Errorf("--mount %s", got)
	}
}

func TestArgs_Runs_ArePinnedToOneCPUUnlessAllCPUsAreAsked(t *testing.T) {
	all := spec()
	all.AllCPUs = true
	pinned, unpinned := values(sandboxWith(nil).args(spec(), 0, 0), "--max_cpus"), values(sandboxWith(nil).args(all, 0, 0), "--max_cpus")
	if !slices.Equal(pinned, []string{"1"}) || len(unpinned) != 0 {
		t.Errorf("--max_cpus %v pinned, %v with all CPUs", pinned, unpinned)
	}
}

func TestArgs_Policy_ChoosesTheSeccompRules(t *testing.T) {
	build := spec()
	build.Syscalls = Build
	solution, toolchain := value(t, sandboxWith(nil).args(spec(), 0, 0), "--seccomp_string"), value(t, sandboxWith(nil).args(build, 0, 0), "--seccomp_string")
	if !strings.HasSuffix(solution, "DEFAULT ERRNO(38)") || !strings.HasSuffix(toolchain, "DEFAULT ALLOW") {
		t.Errorf("solution policy ends %q, build policy ends %q", solution[len(solution)-20:], toolchain[len(toolchain)-20:])
	}
}

func TestArgs_Program_RunsUnderTheInitWithItsEnvironment(t *testing.T) {
	args := sandboxWith(nil).args(spec(), 0, 0)
	separator := slices.Index(args, "--")
	if separator < 0 {
		t.Fatalf("no -- in %q", args)
	}
	got := strings.Join(args[separator:], " ")
	if got != "-- /.yato-init --sandbox-init 3 ./main x" || !slices.Equal(values(args, "--env"), []string{"PATH=/usr/bin"}) ||
		!slices.Contains(values(args, "--bindmount_ro"), "/opt/yato-init:/.yato-init") {
		t.Errorf("command %q, env %q", got, values(args, "--env"))
	}
}

func TestArgs_IgnoringSigpipe_AsksTheInitForIt(t *testing.T) {
	ignoring := spec()
	ignoring.IgnoreSigpipe = true
	args := sandboxWith(nil).args(ignoring, 0, 0)
	if got := strings.Join(args[slices.Index(args, "--"):], " "); got != "-- /.yato-init --sandbox-init 3 --ignore-sigpipe ./main x" {
		t.Errorf("command %q", got)
	}
}

func TestParseReport_ReadsTheInitsLine(t *testing.T) {
	got, ok := parseReport("2816 1250000 250400 51200\n")
	want := report{status: syscall.WaitStatus(2816), cpuMs: 1500, memoryKb: 51200}
	if !ok || got != want {
		t.Errorf("parseReport = %+v, %v; want %+v", got, ok, want)
	}
}

func TestParseReport_AnythingElse_IsNoReport(t *testing.T) {
	for _, text := range []string{"", "0 1 2", "0 1 2 x\n", "0 1 2 3 4\n", "0 1 2 3"} {
		if _, ok := parseReport(text); ok {
			t.Errorf("parseReport(%q) accepted", text)
		}
	}
}

// exited and signaled are wait statuses as the kernel encodes them.
func exited(code int) syscall.WaitStatus                { return syscall.WaitStatus(code << 8) }
func signaled(signal syscall.Signal) syscall.WaitStatus { return syscall.WaitStatus(signal) }

func TestClassify_Report_IsJudgedAgainstTheLimitsInOrder(t *testing.T) {
	cases := []struct {
		name         string
		report       report
		timedOut     bool
		memoryCgroup bool
		want         Status
		pastOutput   bool
	}{
		{"clean exit", report{exited(0), 100, 1000}, false, false, Exited, false},
		{"wall clock", report{exited(0), 100, 1000}, true, false, TimeLimit, false},
		{"wall clock before memory", report{exited(0), 100, 900000}, true, false, TimeLimit, false},
		{"CPU over the limit", report{exited(0), 1501, 1000}, false, false, TimeLimit, false},
		{"SIGXCPU", report{signaled(syscall.SIGXCPU), 100, 1000}, false, false, TimeLimit, false},
		{"peak memory", report{exited(0), 100, 262145}, false, false, MemoryLimit, false},
		{"memory before output", report{signaled(syscall.SIGXFSZ), 100, 262145}, false, false, MemoryLimit, false},
		{"SIGXFSZ", report{signaled(syscall.SIGXFSZ), 100, 1000}, false, false, OutputLimit, false},
		{"SIGSYS", report{signaled(syscall.SIGSYS), 100, 1000}, false, false, Restricted, false},
		{"SIGKILL near the CPU limit", report{signaled(syscall.SIGKILL), 500, 1000}, false, true, TimeLimit, false},
		{"SIGKILL with a cgroup", report{signaled(syscall.SIGKILL), 499, 1000}, false, true, MemoryLimit, false},
		{"SIGKILL without a cgroup", report{signaled(syscall.SIGKILL), 499, 1000}, false, false, Signaled, false},
		{"crash", report{signaled(syscall.SIGSEGV), 100, 1000}, false, true, Signaled, false},
		{"failure", report{exited(3), 100, 1000}, false, false, Exited, false},
		// Output past the limit, however the program ended (Python ignores
		// SIGXFSZ: its write fails, and it exits with an error)...
		{"failure past the output limit", report{exited(1), 100, 1000}, false, false, OutputLimit, true},
		{"crash past the output limit", report{signaled(syscall.SIGABRT), 100, 1000}, false, false, OutputLimit, true},
		{"clean exit past the output limit", report{exited(0), 100, 1000}, false, false, OutputLimit, true},
		// ...unless another limit or a forbidden call ended it.
		{"memory before output past the limit", report{exited(1), 100, 262145}, false, false, MemoryLimit, true},
		{"SIGSYS before output past the limit", report{signaled(syscall.SIGSYS), 100, 1000}, false, false, Restricted, true},
		{"SIGKILL near the CPU limit before output past the limit", report{signaled(syscall.SIGKILL), 500, 1000}, false, true, TimeLimit, true},
		{"SIGKILL with a cgroup before output past the limit", report{signaled(syscall.SIGKILL), 499, 1000}, false, true, MemoryLimit, true},
	}
	for _, c := range cases {
		if got := classify(c.report, limits, c.timedOut, c.memoryCgroup, c.pastOutput).Status; got != c.want {
			t.Errorf("%s: status %d, want %d", c.name, got, c.want)
		}
	}
}

func TestClassify_Report_KeepsTheUsageExitCodeAndSignal(t *testing.T) {
	got := []Result{
		classify(report{exited(3), 120, 3400}, limits, false, false, false),
		classify(report{signaled(syscall.SIGSEGV), 0, 0}, limits, false, false, false),
	}
	want := []Result{
		{Status: Exited, ExitCode: 3, CPUMs: 120, MemoryKb: 3400},
		{Status: Signaled, Signal: syscall.SIGSEGV},
	}
	if !slices.Equal(got, want) {
		t.Errorf("got %+v\nwant %+v", got, want)
	}
}

func TestClassifyUnreported_JailThatEndedWithoutAReport_IsJudgedByHowNsjailEnded(t *testing.T) {
	cases := []struct {
		name                           string
		killed, timedOut, memoryCgroup bool
		log                            string
		want                           Result
	}{
		{"killed with a cgroup", true, false, true, "", Result{Status: MemoryLimit, MemoryKb: limits.MemoryKb}},
		{"killed without a cgroup", true, false, false, "", Result{Status: TimeLimit, CPUMs: limits.CPUMs}},
		{"wall clock", false, true, true, "", Result{Status: TimeLimit, CPUMs: limits.CPUMs}},
		{"nsjail's time limit", true, false, true, "[I] pid=9 run time >= time limit (2 >= 2)", Result{Status: TimeLimit, CPUMs: limits.CPUMs}},
		{"setup failure", false, false, true, "[E] mount failed\n", Result{Status: InternalError, Error: "[E] mount failed"}},
	}
	for _, c := range cases {
		if got := classifyUnreported(c.killed, c.timedOut, c.log, limits, c.memoryCgroup); got != c.want {
			t.Errorf("%s: %+v, want %+v", c.name, got, c.want)
		}
	}
}

func TestSummarizeLog_KeepsNsjailsErrorLines(t *testing.T) {
	log := "[I] Mode: STANDALONE_ONCE\n[E] mount('/box') failed\n[W] something\n[F] cannot continue\n"
	if got := summarizeLog(log); got != "[E] mount('/box') failed\n[F] cannot continue" {
		t.Errorf("summary %q", got)
	}
}

func TestSummarizeLog_WithoutErrorLines_KeepsTheTail(t *testing.T) {
	log := strings.Repeat("x", 1000) + "\n"
	if got := summarizeLog(log); got != strings.Repeat("x", 599) {
		t.Errorf("summary %d bytes, want the last 600 without the line break", len(got))
	}
}

func TestSummarizeLog_Empty_SaysSo(t *testing.T) {
	if got := summarizeLog(""); got != "nsjail failed without a message" {
		t.Errorf("summary %q", got)
	}
}

func TestSignalName_IsCapitalizedLikeStrsignal(t *testing.T) {
	if got := SignalName(syscall.SIGSEGV); got != "Segmentation fault" {
		t.Errorf("SignalName(SIGSEGV) = %q", got)
	}
}

func TestRun_EmptyArgv_IsRefused(t *testing.T) {
	if got := sandboxWith(nil).Run(RunSpec{}); got.Status != InternalError || got.Error != "empty argv" {
		t.Errorf("Run = %+v", got)
	}
}
