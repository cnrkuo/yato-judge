package sandbox_test

// Integration tests: real jails, run with nsjail and yato-init (see jailtest).

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"

	"github.com/cnrkuo/yato-judge/judge/internal/jailtest"
	"github.com/cnrkuo/yato-judge/judge/internal/sandbox"
)

func TestMain(m *testing.M) { os.Exit(jailtest.Main(m)) }

// jail runs shell scripts in <dir>/box, writing to <dir>/out: outside the
// box, like the judge's private io/ directory.
type jail struct {
	sandbox *sandbox.Sandbox
	dir     string
	box     string
}

func newJail(t *testing.T) *jail {
	t.Helper()
	settings := jailtest.Settings(t)
	dir := jailtest.Dir(t)
	box := filepath.Join(dir, "box")
	if err := os.Mkdir(box, 0o777); err != nil {
		t.Fatal(err)
	}
	_ = os.Chmod(box, 0o777)
	return &jail{sandbox.New(settings), dir, box}
}

// withoutCgroup makes the jail bound memory with rlimits only.
func (j *jail) withoutCgroup(t *testing.T) *jail {
	settings := jailtest.Settings(t)
	settings.MemoryCgroup = nil
	j.sandbox = sandbox.New(settings)
	return j
}

func (j *jail) shell(script string) sandbox.RunSpec {
	return sandbox.RunSpec{
		Argv:   []string{"/bin/sh", "-c", script},
		Env:    []string{"PATH=/usr/bin:/bin"},
		Cwd:    j.box,
		Stdout: filepath.Join(j.dir, "out"),
		Limits: sandbox.Limits{CPUMs: 2000, WallMs: 5000, MemoryKb: 262144, OutputKb: 1024, MaxProcesses: 64, TmpKb: 16384},
	}
}

func (j *jail) python(code string) sandbox.RunSpec {
	spec := j.shell("")
	spec.Argv = []string{"/usr/bin/python3", "-c", code}
	return spec
}

func (j *jail) run(spec sandbox.RunSpec) sandbox.Result { return j.sandbox.Run(spec) }
func (j *jail) runShell(script string) sandbox.Result   { return j.run(j.shell(script)) }
func (j *jail) out() string                             { return jailtest.ReadFile(filepath.Join(j.dir, "out")) }

func memoryCgroup(t *testing.T) {
	t.Helper()
	if jailtest.Settings(t).MemoryCgroup == nil {
		t.Skip("no memory cgroup (needs a writable cgroup v2 with the memory controller)")
	}
}

func TestRun_Program_RunsInTheBox(t *testing.T) {
	j := newJail(t)
	jailtest.WriteFile(t, filepath.Join(j.box, "in"), "20 22\n")
	result := j.runShell("read a b < in; echo $((a + b))")
	if result.Status != sandbox.Exited || result.ExitCode != 0 || j.out() != "42\n" {
		t.Errorf("result %+v, output %q", result, j.out())
	}
}

func TestRun_Stdin_IsFedFromAFile(t *testing.T) {
	j := newJail(t)
	jailtest.WriteFile(t, filepath.Join(j.box, "in"), "20 22\n")
	spec := j.shell("read a b; echo $((a * b))")
	spec.Stdin = filepath.Join(j.box, "in")
	if result := j.run(spec); result.Status != sandbox.Exited || j.out() != "440\n" {
		t.Errorf("result %+v, output %q", result, j.out())
	}
}

func TestRun_TwoJailsConnectedByAPipe_TalkAndTheParentClosesItsEnds(t *testing.T) {
	j := newJail(t)
	jailtest.WriteFile(t, filepath.Join(j.box, "in"), "hello world\n")
	toHead, fromCat, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	cat := j.shell("cat in")
	cat.StdoutFile = fromCat
	head := j.shell("head -c 5")
	head.StdinFile = toHead

	results := make([]sandbox.Result, 2)
	var runs sync.WaitGroup
	runs.Add(2)
	go func() {
		defer runs.Done()
		results[0] = j.run(cat)
	}()
	go func() {
		defer runs.Done()
		results[1] = j.run(head)
	}()

	finished := make(chan struct{})
	go func() {
		runs.Wait()
		close(finished)
	}()
	select {
	case <-finished:
	case <-time.After(5 * time.Second):
		t.Fatal("the two jails did not end; the parent kept a pipe end open")
	}
	if j.out() != "hello" {
		t.Errorf("head printed %q", j.out())
	}
	for _, result := range results {
		if result.Status != sandbox.Exited || result.ExitCode != 0 {
			t.Errorf("result %+v", result)
		}
	}
	// Run closed its copies of the given ends once the jails started.
	for _, file := range []*os.File{toHead, fromCat} {
		if err := file.Close(); !errors.Is(err, os.ErrClosed) {
			t.Errorf("the given pipe end is not closed: %v", err)
		}
	}
}

func TestRun_WritingToAPipeNobodyReads_KillsTheProgramUnlessItIgnoresSigpipe(t *testing.T) {
	j := newJail(t)
	for _, ignore := range []bool{false, true} {
		reader, writer, err := os.Pipe()
		if err != nil {
			t.Fatal(err)
		}
		reader.Close()
		spec := j.shell("/bin/echo reply; exit 7")
		if !ignore {
			// Without a fork, so the signal ends the program itself.
			spec = j.shell("exec /bin/echo reply")
		}
		spec.StdoutFile, spec.IgnoreSigpipe = writer, ignore
		result := j.run(spec)
		if ignore && (result.Status != sandbox.Exited || result.ExitCode != 7) {
			t.Errorf("ignoring SIGPIPE: result %+v", result)
		}
		if !ignore && (result.Status != sandbox.Signaled || result.Signal != syscall.SIGPIPE) {
			t.Errorf("by default: result %+v", result)
		}
	}
}

func TestRun_StreamsNotGiven_AreDevNull(t *testing.T) {
	j := newJail(t)
	if j.runShell("readlink /proc/self/fd/0 /proc/self/fd/2"); j.out() != "/dev/null\n/dev/null\n" {
		t.Errorf("stdin and stderr are %q", j.out())
	}
}

func TestRun_StdoutAndStderrToOneFile_Interleave(t *testing.T) {
	j := newJail(t)
	spec := j.shell("echo a; echo b >&2; echo c")
	spec.Stderr = spec.Stdout
	if j.run(spec); j.out() != "a\nb\nc\n" {
		t.Errorf("output %q", j.out())
	}
}

func TestRun_ExitCode_IsReported(t *testing.T) {
	j := newJail(t)
	if result := j.runShell("exit 3"); result.Status != sandbox.Exited || result.ExitCode != 3 {
		t.Errorf("result %+v", result)
	}
}

func TestRun_ProgramKilledBySignal_IsReportedWithIt(t *testing.T) {
	j := newJail(t)
	// The program is not PID 1 of its namespace, so it can signal itself to death.
	for _, signal := range []syscall.Signal{syscall.SIGSEGV, syscall.SIGABRT} {
		result := j.runShell("kill -" + strconv.Itoa(int(signal)) + " $$; echo survived")
		if result.Status != sandbox.Signaled || result.Signal != signal || j.out() != "" {
			t.Errorf("signal %d: result %+v, output %q", signal, result, j.out())
		}
	}
}

func TestRun_MissingProgram_IsTheProgramsFailure(t *testing.T) {
	j := newJail(t)
	result := j.runShell("exec /no/such/program")
	if result.Status != sandbox.Exited || result.ExitCode != sandbox.ExitCannotExecute {
		t.Errorf("result %+v", result)
	}
}

func TestRun_SleepingPastTheWallClock_IsATimeLimitAndLeavesNoCgroup(t *testing.T) {
	j := newJail(t)
	spec := j.shell("sleep 10")
	spec.Limits.WallMs = 300
	result := j.run(spec)
	if result.Status != sandbox.TimeLimit || result.WallMs >= 3000 {
		t.Errorf("result %+v", result)
	}
	if memory := jailtest.Settings(t).MemoryCgroup; memory != nil {
		entries, _ := os.ReadDir(memory.Path)
		for _, entry := range entries {
			if strings.HasPrefix(entry.Name(), "NSJAIL.") {
				t.Errorf("left %s", entry.Name())
			}
		}
	}
}

func TestRun_SpinningPastTheCPULimit_IsATimeLimit(t *testing.T) {
	j := newJail(t)
	spec := j.shell("while :; do :; done")
	spec.Limits.CPUMs = 300
	if result := j.run(spec); result.Status != sandbox.TimeLimit {
		t.Errorf("result %+v", result)
	}
}

func TestRun_WritingPastTheOutputLimit_IsAnOutputLimit(t *testing.T) {
	j := newJail(t)
	result := j.runShell("exec yes")
	info, err := os.Stat(filepath.Join(j.dir, "out"))
	// Stopped at the limit (1 MiB) and the one MiB written past it to show it.
	if result.Status != sandbox.OutputLimit || err != nil || info.Size() > 2*1024*1024 {
		t.Errorf("result %+v, output %v bytes (%v)", result, info.Size(), err)
	}
}

func TestRun_PythonWritingPastTheOutputLimit_IsAnOutputLimit(t *testing.T) {
	// Python ignores SIGXFSZ, so the write fails and it exits with an error.
	j := newJail(t)
	if result := j.run(j.python("print('x' * (2 << 20))")); result.Status != sandbox.OutputLimit {
		t.Errorf("result %+v", result)
	}
}

func TestRun_WritingPastTheOutputLimitThenExitingCleanly_IsAnOutputLimit(t *testing.T) {
	j := newJail(t)
	if result := j.run(j.python("import sys\nsys.stdout.write('x' * (3 << 19))")); result.Status != sandbox.OutputLimit {
		t.Errorf("result %+v", result)
	}
}

func TestRun_WritingExactlyTheOutputLimitThenFailing_IsThatFailure(t *testing.T) {
	j := newJail(t)
	result := j.run(j.python("import sys\nsys.stdout.write('x' * (1 << 20))\nsys.stdout.flush()\nsys.exit(3)"))
	if result.Status != sandbox.Exited || result.ExitCode != 3 {
		t.Errorf("result %+v", result)
	}
}

func TestRun_FileInTmp_IsBoundedByTheSizeOfTmp(t *testing.T) {
	j := newJail(t)
	spec := j.shell("head -c 3145728 /dev/zero > /tmp/big 2> /dev/null; wc -c < /tmp/big")
	spec.Limits.TmpKb, spec.Limits.OutputKb = 1024, 65536
	if result := j.run(spec); result.Status != sandbox.Exited || strings.TrimSpace(j.out()) != "1048576" {
		t.Errorf("result %+v, /tmp/big has %q bytes", result, j.out())
	}
}

// useMemory touches mb MiB at once, under a 128 MiB limit.
func (j *jail) useMemory(mb int) sandbox.Result {
	spec := j.shell("exec python3 -c 'b = bytearray(" + strconv.Itoa(mb) + " * 1024 * 1024); print(len(b))'")
	spec.Limits.MemoryKb = 131072
	return j.run(spec)
}

// reserveMemory reserves 1 GiB of address space without touching it, under a 128 MiB limit.
func (j *jail) reserveMemory() sandbox.Result {
	spec := j.shell(`exec python3 -c 'import mmap; m = mmap.mmap(-1, 1 << 30); print("ok")'`)
	spec.Limits.MemoryKb = 131072
	return j.run(spec)
}

func TestRun_WithACgroupUsingMoreThanTheLimit_IsAMemoryLimit(t *testing.T) {
	memoryCgroup(t)
	j := newJail(t)
	if result := j.useMemory(400); result.Status != sandbox.MemoryLimit {
		t.Errorf("result %+v", result)
	}
}

func TestRun_WithACgroupUsingLessThanTheLimit_Exits(t *testing.T) {
	memoryCgroup(t)
	j := newJail(t)
	if result := j.useMemory(40); result.Status != sandbox.Exited || result.ExitCode != 0 {
		t.Errorf("result %+v", result)
	}
}

func TestRun_WithACgroupReservingUntouchedMemory_Exits(t *testing.T) {
	memoryCgroup(t)
	j := newJail(t)
	if result := j.reserveMemory(); result.Status != sandbox.Exited || result.ExitCode != 0 || j.out() != "ok\n" {
		t.Errorf("result %+v, output %q", result, j.out())
	}
}

func TestRun_WithoutACgroupUsingMoreThanTheLimit_Fails(t *testing.T) {
	j := newJail(t).withoutCgroup(t)
	// The allocation fails outright, or succeeds and peak RSS is over the limit.
	result := j.useMemory(400)
	if result.Status != sandbox.MemoryLimit && (result.Status != sandbox.Exited || result.ExitCode == 0) {
		t.Errorf("result %+v", result)
	}
}

func TestRun_WithoutACgroupReservingMoreThanTheAddressSpaceLimit_Fails(t *testing.T) {
	j := newJail(t).withoutCgroup(t)
	if result := j.reserveMemory(); result.Status != sandbox.Exited || result.ExitCode == 0 {
		t.Errorf("result %+v", result)
	}
}

func TestRun_WithoutACgroupThreadsBesideMuchMemory_Run(t *testing.T) {
	j := newJail(t).withoutCgroup(t)
	// Each thread's stack is reserved address space, which the rlimit counts.
	result := j.run(j.python(`import threading
held = bytearray(64 << 20)
threads = [threading.Thread(target=sum, args=(range(1000),)) for _ in range(8)]
for thread in threads: thread.start()
for thread in threads: thread.join()
print(len(threads))
`))
	if result.Status != sandbox.Exited || j.out() != "8\n" {
		t.Errorf("result %+v, output %q", result, j.out())
	}
}

func TestRun_EscapeAttempt_IsRestricted(t *testing.T) {
	j := newJail(t)
	if result := j.runShell("exec unshare -U true"); result.Status != sandbox.Restricted || result.Signal != syscall.SIGSYS {
		t.Errorf("result %+v", result)
	}
}

func TestRun_Socket_FailsSoftly(t *testing.T) {
	j := newJail(t)
	result := j.runShell("python3 -c 'import socket; socket.socket()' 2>&1; echo rc=$?")
	if result.Status != sandbox.Exited || !strings.Contains(j.out(), "Operation not permitted") {
		t.Errorf("result %+v, output %q", result, j.out())
	}
}

const setAffinity = `import os
try:
    os.sched_setaffinity(0, os.sched_getaffinity(0))
    print('changed')
except OSError as error:
    print(error.errno)
`

func TestRun_SolutionCallingOutsideItsWhitelist_GetsENOSYS(t *testing.T) {
	j := newJail(t)
	// sched_setaffinity would undo --max_cpus.
	if result := j.run(j.python(setAffinity)); result.Status != sandbox.Exited || j.out() != "38\n" {
		t.Errorf("result %+v, output %q", result, j.out())
	}
}

func TestRun_Build_MayCallOutsideTheSolutionsWhitelist(t *testing.T) {
	j := newJail(t)
	spec := j.python(setAffinity)
	spec.Syscalls = sandbox.Build
	if result := j.run(spec); result.Status != sandbox.Exited || j.out() != "changed\n" {
		t.Errorf("result %+v, output %q", result, j.out())
	}
}

func TestRun_SolutionAskingHowMuchAPipeHolds_IsAnswered(t *testing.T) {
	j := newJail(t)
	// Java asks this when it reads a pipe, and its System.in fails without an answer.
	code := `import fcntl, os, struct, termios
reader, writer = os.pipe()
os.write(writer, b'abc')
print(struct.unpack('i', fcntl.ioctl(reader, termios.FIONREAD, bytes(4)))[0])
`
	if result := j.run(j.python(code)); result.Status != sandbox.Exited || j.out() != "3\n" {
		t.Errorf("result %+v, output %q", result, j.out())
	}
}

func TestRun_Program_SeesOnlyUsrItsBoxAndTmp(t *testing.T) {
	j := newJail(t)
	jailtest.WriteFile(t, filepath.Join(j.dir, "secret"), "expected answer\n")
	j.runShell("cat ../secret /etc/passwd 2>/dev/null; ls /; echo end")
	listing := j.out()
	if strings.Contains(listing, "expected answer") || strings.Contains(listing, "home") ||
		!strings.Contains(listing, "box") || !strings.Contains(listing, "end") {
		t.Errorf("listing %q", listing)
	}
}

func TestRun_ReadonlyBox_CannotBeWrittenButTmpCan(t *testing.T) {
	j := newJail(t)
	spec := j.shell("echo x > created; echo t > /tmp/t && cat /tmp/t")
	spec.ReadonlyCwd = true
	result := j.run(spec)
	_, created := os.Stat(filepath.Join(j.box, "created"))
	if result.Status != sandbox.Exited || created == nil || j.out() != "t\n" {
		t.Errorf("result %+v, output %q, created: %v", result, j.out(), created == nil)
	}
}

func TestRun_Program_SeesNoNetworkButLoopbackAndNoOtherProcesses(t *testing.T) {
	j := newJail(t)
	j.runShell("ls /sys/class/net 2>/dev/null | grep -v '^lo$'; ls /proc | grep -c '^[0-9]'")
	if processes, err := strconv.Atoi(strings.TrimSpace(j.out())); err != nil || processes > 4 { // init, sh, ls, grep
		t.Errorf("output %q", j.out())
	}
}

func TestRun_ProcessLeftBehind_DoesNotOutliveTheProgram(t *testing.T) {
	j := newJail(t)
	j.runShell("(sleep 2; echo late > straggler) & exit 0")
	time.Sleep(2500 * time.Millisecond)
	if _, err := os.Stat(filepath.Join(j.box, "straggler")); err == nil {
		t.Error("the straggler wrote its file")
	}
}

func TestRun_Program_CannotForgeTheInitsReport(t *testing.T) {
	j := newJail(t)
	// The init runs as the program's uid; were it dumpable, its report pipe
	// would be open to the program at /proc/1/fd/3.
	result := j.runShell("echo '0 0 0 0' > /proc/1/fd/3; exit 3")
	if result.Status != sandbox.Exited || result.ExitCode != 3 {
		t.Errorf("result %+v", result)
	}
}

func TestRun_CPUOfProcessesTheProgramNeverWaitsFor_Counts(t *testing.T) {
	j := newJail(t)
	// A worker burns a second of CPU and leaves; the program waits for word
	// from it, not for it, so the worker is reaped only after the program ends.
	spec := j.python(`import os, time
r, w = os.pipe()
if os.fork() == 0:
    end = time.process_time() + 1.0
    while time.process_time() < end:
        pass
    os.write(w, b'x')
    os._exit(0)
os.read(r, 1)
`)
	spec.Limits.CPUMs = 500
	if result := j.run(spec); result.Status != sandbox.TimeLimit {
		t.Errorf("result %+v", result)
	}
}

func TestRun_ManyJailsWhileTheGarbageCollectorRuns_AllFinish(t *testing.T) {
	j := newJail(t)
	// Pdeathsig follows the thread that started nsjail: were it tied to a
	// thread that goes away, nsjail would be killed mid-run.
	stop := make(chan struct{})
	go func() {
		for {
			select {
			case <-stop:
				return
			default:
				runtime.GC()
			}
		}
	}()
	defer close(stop)
	var wg sync.WaitGroup
	results := make([]sandbox.Result, 8)
	for i := range results {
		wg.Add(1)
		go func() {
			defer wg.Done()
			spec := j.shell("sleep 0.3; exit 7")
			spec.Stdout = ""
			results[i] = j.run(spec)
		}()
	}
	wg.Wait()
	for i, result := range results {
		if result.Status != sandbox.Exited || result.ExitCode != 7 {
			t.Errorf("jail %d: %+v", i, result)
		}
	}
}
