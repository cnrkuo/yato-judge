// Package sandbox runs one program to completion inside an nsjail jail.
//
// The jail has its own mount, PID, network, IPC, UTS, cgroup and user
// namespaces. Its filesystem is built from scratch: /usr (and the /bin, /lib,
// /lib64 links), the dynamic-linker cache, /etc/alternatives, three device
// nodes, a private /tmp and the work directory as /box. Nothing else of the
// host (testdata cache, captured output, the judge's config and token)
// exists inside it. No network, no other processes. rlimits bound CPU,
// output, processes and open files; memory is bounded by a cgroup when one
// is configured, by an address-space rlimit otherwise. A seccomp policy kills
// the program on dangerous system calls; a solution may make only the calls
// on its whitelist.
//
// The program does not run as PID 1 of its namespace: yato-init does, and
// reports the program's exact exit status and resource usage back.
package sandbox

import (
	"fmt"
	"io"
	"os"
	"os/exec"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/cnrkuo/yato-judge/judge/internal/cgroup"
)

// Settings are fixed for the life of the judge.
type Settings struct {
	// Nsjail is the nsjail binary; a bare name is looked up in PATH.
	Nsjail string
	// Init is yato-init, which runs as PID 1 inside every jail.
	Init string
	// RunUID and RunGID are who programs run as when the judge runs as root.
	RunUID, RunGID uint32
	// MemoryCgroup, when set, gives every jail a cgroup with a hard memory
	// limit, and memory-limit kills are reported as such. Without it, memory
	// is bounded by an address-space rlimit only.
	MemoryCgroup *cgroup.MemoryCgroup
}

// Limits bound one run.
type Limits struct {
	// CPUMs is CPU time (user + system).
	CPUMs int64
	// WallMs is real time; it guards against sleeping or blocked programs.
	WallMs int64
	// MemoryKb is peak resident memory. With a memory cgroup the kernel also
	// enforces it, killing the program once it (plus its /tmp and some
	// headroom) needs more.
	MemoryKb int64
	// OutputKb is the most the program may write to its stdout or stderr file,
	// rounded up to whole MiB. Any file may grow one MiB past it (RLIMIT_FSIZE),
	// so that output past the limit shows; files in /tmp are bounded by TmpKb.
	OutputKb int64
	// MaxProcesses is the processes and threads the program may have at once (RLIMIT_NPROC).
	MaxProcesses int
	// TmpKb is the size of the private /tmp, which bounds the files the program writes there.
	TmpKb int64
}

// DefaultLimits are the limits of a run that sets none of its own.
func DefaultLimits() Limits {
	return Limits{CPUMs: 1000, WallMs: 4000, MemoryKb: 262144, OutputKb: 65536, MaxProcesses: 64, TmpKb: 16384}
}

// Policy is which system calls a jail allows.
type Policy int

const (
	// Solution is for a submitted program: only what solutions need; anything else fails with ENOSYS.
	Solution Policy = iota
	// Build is for a trusted toolchain (compiler, checker): anything but what would leave the jail.
	Build
)

// RunSpec describes one run.
type RunSpec struct {
	// Argv[0] is resolved inside the jail: absolute, or relative to the work directory.
	Argv []string
	Env  []string
	// Cwd is the host directory that becomes the program's working directory, /box.
	Cwd string
	// Stdin, Stdout and Stderr are host files for the standard streams; empty means /dev/null.
	Stdin, Stdout, Stderr string
	// StdinFile and StdoutFile, when set, are open files used instead of
	// Stdin and Stdout, and the sandbox closes them once the jail has started,
	// so the other end of a pipe sees end-of-file. It owns them from then on.
	StdinFile, StdoutFile *os.File
	Limits                Limits
	// ReadonlyCwd mounts the work directory read-only (testcase runs) instead of read-write (compilation).
	ReadonlyCwd bool
	Syscalls    Policy
	// AllCPUs lets the program use every CPU; by default it is pinned to one,
	// so timings are comparable across machines.
	AllCPUs bool
	// IgnoreSigpipe starts the program with SIGPIPE ignored, so writing to a
	// pipe whose reader has exited fails instead of killing it.
	IgnoreSigpipe bool
}

// Status is how a run ended.
type Status int

const (
	// InternalError means the sandbox itself failed; see Result.Error.
	InternalError Status = iota
	Exited
	Signaled
	TimeLimit
	MemoryLimit
	OutputLimit
	// Restricted means the syscall filter killed the program.
	Restricted
)

// Result is what a run did.
type Result struct {
	Status   Status
	ExitCode int
	Signal   syscall.Signal
	CPUMs    int64
	WallMs   int64
	MemoryKb int64
	Error    string
}

// Exit statuses the sandbox itself produces, following the shell's conventions.
const (
	// ExitInitFailed: yato-init could not run or wait for the program.
	ExitInitFailed = 125
	// ExitCannotExecute: the program could not be executed.
	ExitCannotExecute = 127
)

// Sandbox runs programs in jails.
type Sandbox struct{ settings Settings }

// New makes a sandbox with settings.
func New(settings Settings) *Sandbox { return &Sandbox{settings} }

const (
	// box is where the work directory appears inside the jail.
	box = "/box"
	// initPath is where yato-init appears inside the jail.
	initPath = "/.yato-init"
	// statusFd is the descriptor the init's report arrives on, inside and outside the jail.
	statusFd = 3
	// logFd is where nsjail logs; the judge reads it only when something failed.
	logFd = 4
	// killedStatus is how nsjail reports a jail it had to kill (shell convention: 128 + signal).
	killedStatus = 128 + int(syscall.SIGKILL)
	// cgroupHeadroomKb is the room a memory cgroup leaves above the memory
	// limit: the init, page tables and the program's page cache are charged to
	// the cgroup too. (The private /tmp is charged as well and is added on top.)
	cgroupHeadroomKb = 32768
	// terminateGrace is how long nsjail gets to stop a jail cleanly before it is killed.
	terminateGrace = time.Second
	// unprivilegedID is the uid/gid inside the jail when the judge is not root
	// (any id works; only one can be mapped).
	unprivilegedID = 1000
	// pipeGrace is how long the pipes are read after nsjail is gone, in case
	// something still holds them open.
	pipeGrace = time.Second
)

// restricted are the seccomp rules both policies share, in nsjail's Kafel
// language. Namespaces, the user ids and file systems are what keep a
// program in; these kill on the system calls that have no business in a
// jail, which is also what the "Restricted Function" verdict reports. Kafel
// spells some calls as the kernel does: umount (166), newfstat, newuname, sendfile64.
const restricted = "  KILL_PROCESS {" +
	"    ptrace, process_vm_readv, process_vm_writev, mount, umount, pivot_root, chroot, unshare, setns," +
	"    bpf, perf_event_open, userfaultfd, io_uring_setup, kexec_load, init_module, finit_module," +
	"    delete_module, reboot, swapon, swapoff, acct, keyctl, add_key, request_key, open_by_handle_at," +
	"    settimeofday, clock_settime, sethostname, setdomainname," +
	// clone() creating any namespace (CLONE_NEWNS|NEWCGROUP|NEWUTS|NEWIPC|NEWUSER|NEWPID|NEWNET).
	"    clone { (clone_flags & 0x7e020000) != 0 }" +
	"  }," +
	// Runtimes probe these and cope with failure, so fail softly.
	"  ERRNO(1) { socket, socketpair }," +
	// glibc falls back to clone(), whose flags the rules can inspect.
	"  ERRNO(38) { clone3 }"

// legacyCalls are the system calls x86-64 has beside their *at and newer
// forms, which glibc still uses there; other architectures do not have them.
func legacyCalls() string {
	if runtime.GOARCH != "amd64" {
		return ""
	}
	return "    open, newstat, newlstat, access, readlink, unlink, mkdir, rmdir, rename, pipe, dup2, poll, select," +
		"    fork, vfork, time, alarm, pause, getpgrp, arch_prctl,"
}

// buildPolicy allows everything else: compilers, linkers and checkers are
// trusted toolchains, and fork, exec and probe freely.
func buildPolicy() string {
	return "POLICY build {" + restricted + "} USE build DEFAULT ALLOW"
}

// solutionPolicy allows only what solutions need, as traced from programs in
// every language the judge runs (threads, the clock, randomness, much
// memory, crashes) and the init around them. Anything else fails with
// ENOSYS, as on a kernel without it, which runtimes cope with. Left out on
// purpose: sched_setaffinity, which would undo --max_cpus.
func solutionPolicy() string {
	return "POLICY solution {" + restricted +
		"," +
		"  ALLOW {" +
		"    read, write, readv, writev, pread64, pwrite64, lseek, close, dup, dup3, pipe2, fcntl," +
		"    ppoll, pselect6, sendfile64, splice, copy_file_range, fadvise64, ftruncate, fsync, fdatasync," +
		"    openat, newfstatat, newfstat, statx, statfs, fstatfs, faccessat, faccessat2, readlinkat," +
		"    getcwd, getdents64, chdir, fchdir, umask, unlinkat, mkdirat, renameat, renameat2," +
		"    brk, mmap, munmap, mremap, mprotect, madvise," +
		"    execve, exit, exit_group, wait4, waitid, kill, tgkill, tkill," +
		"    getpid, getppid, gettid, getuid, geteuid, getgid, getegid, getgroups, getpgid, setpgid," +
		"    getrlimit, prlimit64, getrusage, sched_getaffinity, sched_yield, newuname, sysinfo," +
		"    set_tid_address, set_robust_list, rseq, futex, getrandom," +
		"    nanosleep, clock_nanosleep, clock_gettime, clock_getres, gettimeofday, setitimer, getitimer," +
		"    rt_sigaction, rt_sigprocmask, rt_sigreturn, rt_sigsuspend, rt_sigpending, rt_sigtimedwait," +
		"    sigaltstack, restart_syscall," +
		legacyCalls() +
		// Threads and plain processes; namespaces are killed above.
		"    clone { (clone_flags & 0x7e020000) == 0 }," +
		// Terminal checks (TCGETS, TIOCGWINSZ), close-on-exec (FIONCLEX, FIOCLEX),
		// and how much waits in a pipe (FIONREAD), without which Java cannot read one.
		"    ioctl { cmd == 0x5401 || cmd == 0x5413 || cmd == 0x541b || cmd == 0x5450 || cmd == 0x5451 }," +
		// PR_GET_DUMPABLE, PR_SET_DUMPABLE (the init), PR_SET_NAME, PR_GET_NAME, PR_CAPBSET_READ.
		"    prctl { option == 3 || option == 4 || option == 15 || option == 16 || option == 23 }" +
		"  }" +
		"} USE solution DEFAULT ERRNO(38)"
}

// mib is kb in whole MiB, rounded up, at least 1.
func mib(kb int64) string {
	return strconv.FormatInt(wholeMiB(kb), 10)
}

// wholeMiB is kb rounded up to whole MiB, at least one.
func wholeMiB(kb int64) int64 { return max(1, (kb+1023)/1024) }

// pastOutput says whether the run wrote more than its output limit to the
// file its stdout or stderr went to. RLIMIT_FSIZE is one MiB higher, so
// that writing past the limit succeeds and shows; a program that writes
// exactly the limit has not exceeded it.
func pastOutput(spec RunSpec) bool {
	limit := wholeMiB(spec.Limits.OutputKb) << 20
	for _, path := range []string{spec.Stdout, spec.Stderr} {
		if path == "" {
			continue
		}
		if info, err := os.Stat(path); err == nil && info.Size() > limit {
			return true
		}
	}
	return false
}

// seconds is ms in whole seconds, rounded up, plus one: rlimits and nsjail's
// time limit are backstops; the exact limits are judged from the report.
func seconds(ms int64) string {
	return strconv.FormatInt((ms+999)/1000+1, 10)
}

// systemMounts are the parts of the host filesystem a program may see, all read-only.
func systemMounts() []string {
	args := []string{"--bindmount_ro", "/usr"}
	// Merged-/usr systems link /bin, /lib… into /usr; older ones have real directories.
	for _, top := range []string{"/bin", "/sbin", "/lib", "/lib32", "/lib64", "/libx32"} {
		info, err := os.Lstat(top)
		switch {
		case err != nil:
		case info.Mode()&os.ModeSymlink != 0:
			if target, err := os.Readlink(top); err == nil {
				args = append(args, "--symlink", target+":"+top)
			}
		case info.IsDir():
			args = append(args, "--bindmount_ro", top)
		}
	}
	// The linker cache, and /etc/alternatives which python3, gcc and g++ resolve through.
	for _, path := range []string{"/etc/ld.so.cache", "/etc/alternatives"} {
		if _, err := os.Stat(path); err == nil {
			args = append(args, "--bindmount_ro", path)
		}
	}
	return append(args, "--bindmount", "/dev/null", "--bindmount_ro", "/dev/zero", "--bindmount_ro", "/dev/urandom")
}

// args is nsjail's command line for spec, for a judge running as euid:egid.
func (s *Sandbox) args(spec RunSpec, euid, egid int) []string {
	limits := spec.Limits
	uid, gid := strconv.Itoa(unprivilegedID), strconv.Itoa(unprivilegedID)
	outerUID, outerGID := strconv.Itoa(euid), strconv.Itoa(egid)
	if euid == 0 {
		uid, gid = strconv.FormatUint(uint64(s.settings.RunUID), 10), strconv.FormatUint(uint64(s.settings.RunGID), 10)
		outerUID, outerGID = uid, gid
	}
	// Runtimes reserve far more address space than they touch, so the memory
	// verdict never comes from this limit. With a memory cgroup there is
	// none: an allocation only counts once it is used. Without one, a loose
	// limit is the only backstop.
	addressSpace := mib(limits.MemoryKb*2 + 65536)
	if s.settings.MemoryCgroup != nil {
		addressSpace = "inf"
	}
	args := []string{
		s.settings.Nsjail, "--mode", "o",
		"--log_fd", strconv.Itoa(logFd),
		// nsjail lowers priority by default; judged timings must not depend on it.
		"--nice_level", "0",
		"--hostname", "judge",
		"--user", uid + ":" + outerUID + ":1",
		"--group", gid + ":" + outerGID + ":1",
		// nsjail's own defaults (4 GiB, 600 s, 1 MiB files, 32 files) are all replaced.
		"--rlimit_as", addressSpace,
		// The main thread grows its stack within the memory limit; glibc gives
		// other threads a stack the size of any finite limit, and 2 MiB otherwise.
		"--rlimit_stack", "inf",
		"--rlimit_cpu", seconds(limits.CPUMs),
		// One MiB past the output limit, which is judged from the files' size (see pastOutput).
		"--rlimit_fsize", strconv.FormatInt(wholeMiB(limits.OutputKb)+1, 10),
		"--rlimit_nofile", "256",
		"--rlimit_nproc", strconv.Itoa(limits.MaxProcesses),
		"--rlimit_core", "0",
		// Backstop only: the judge kills the jail itself at the exact wall-clock limit.
		"--time_limit", seconds(limits.WallMs),
		"--pass_fd", strconv.Itoa(statusFd),
	}
	if !spec.AllCPUs {
		args = append(args, "--max_cpus", "1")
	}
	policy := solutionPolicy()
	if spec.Syscalls == Build {
		policy = buildPolicy()
	}
	args = append(args, "--seccomp_string", policy)
	// A hard memory limit for the jail, enforced by the kernel. Swap is not an escape.
	if memory := s.settings.MemoryCgroup; memory != nil {
		bytes := strconv.FormatInt((limits.MemoryKb+limits.TmpKb+cgroupHeadroomKb)*1024, 10)
		args = append(args, "--use_cgroupv2", "--cgroupv2_mount", memory.Path, "--cgroup_mem_max", bytes)
		if memory.LimitsSwap {
			args = append(args, "--cgroup_mem_swap_max", "0")
		}
	}
	args = append(args, systemMounts()...)
	args = append(args, "--mount", "none:/tmp:tmpfs:size="+strconv.FormatInt(limits.TmpKb*1024, 10))
	mount := "--bindmount"
	if spec.ReadonlyCwd {
		mount = "--bindmount_ro"
	}
	args = append(args, mount, spec.Cwd+":"+box, "--cwd", box)
	args = append(args, "--bindmount_ro", s.settings.Init+":"+initPath)
	for _, variable := range spec.Env {
		args = append(args, "--env", variable)
	}
	args = append(args, "--", initPath, "--sandbox-init", strconv.Itoa(statusFd))
	if spec.IgnoreSigpipe {
		args = append(args, "--ignore-sigpipe")
	}
	return append(args, spec.Argv...)
}

// report is what yato-init writes once the program has ended.
type report struct {
	status   syscall.WaitStatus
	cpuMs    int64
	memoryKb int64
}

// parseReport reads the init's line: "<wait status> <user µs> <system µs> <peak RSS KiB>\n".
func parseReport(text string) (report, bool) {
	line, complete := strings.CutSuffix(text, "\n")
	fields := strings.Split(line, " ")
	if !complete || len(fields) != 4 {
		return report{}, false
	}
	var numbers [4]int64
	for i, field := range fields {
		number, err := strconv.ParseInt(field, 10, 64)
		if err != nil {
			return report{}, false
		}
		numbers[i] = number
	}
	return report{syscall.WaitStatus(numbers[0]), numbers[1]/1000 + numbers[2]/1000, numbers[3]}, true
}

// classify judges a run the init reported on: usage against the limits, then
// how it ended. pastOutput says it wrote more than its output limit, which
// is an output limit however it ended, unless another limit or a forbidden
// call ended it: SIGXFSZ alone misses Python, which ignores the signal, so
// its write fails instead and it exits with an error.
func classify(r report, limits Limits, timedOut, memoryCgroup, pastOutput bool) Result {
	result := Result{CPUMs: r.cpuMs, MemoryKb: r.memoryKb}
	if r.status.Exited() {
		result.ExitCode = r.status.ExitStatus()
	}
	if r.status.Signaled() {
		result.Signal = r.status.Signal()
	}
	switch {
	case timedOut || result.CPUMs > limits.CPUMs || result.Signal == syscall.SIGXCPU:
		result.Status = TimeLimit
	case result.MemoryKb > limits.MemoryKb:
		result.Status = MemoryLimit
	case result.Signal == syscall.SIGXFSZ:
		result.Status = OutputLimit
	case result.Signal == syscall.SIGSYS:
		result.Status = Restricted
	// SIGKILL is the hard RLIMIT_CPU limit when it came in just under the
	// measured limit. Otherwise, with a memory cgroup, it is the kernel's OOM
	// killer: no other process in the jail sends SIGKILL (short of the
	// program killing itself). Any other signal is a crash.
	case result.Signal == syscall.SIGKILL && result.CPUMs+1000 >= limits.CPUMs:
		result.Status = TimeLimit
	case result.Signal == syscall.SIGKILL && memoryCgroup:
		result.Status = MemoryLimit
	case pastOutput:
		result.Status = OutputLimit
	case r.status.Signaled():
		result.Status = Signaled
	default:
		result.Status = Exited
	}
	return result
}

// classifyUnreported judges a run without a report: the program never
// finished under the init, because the jail was killed (at the wall-clock
// limit, or by the OOM killer, which may pick the init) or could not be set up.
func classifyUnreported(killed, timedOut bool, log string, limits Limits, memoryCgroup bool) Result {
	timeLimit := timedOut || strings.Contains(log, "time limit")
	switch {
	case killed && !timeLimit && memoryCgroup:
		return Result{Status: MemoryLimit, MemoryKb: limits.MemoryKb}
	case timeLimit || killed:
		return Result{Status: TimeLimit, CPUMs: limits.CPUMs}
	default:
		return Result{Status: InternalError, Error: summarizeLog(log)}
	}
}

// summarizeLog is the error lines of nsjail's log ("[E]", "[F]"), or its tail.
func summarizeLog(log string) string {
	var errors strings.Builder
	for line := range strings.Lines(log) {
		line = strings.TrimSuffix(line, "\n")
		if strings.HasPrefix(line, "[E]") || strings.HasPrefix(line, "[F]") || strings.Contains(line, "cannot") {
			errors.WriteString(line + "\n")
		}
	}
	summary := errors.String()
	if summary == "" {
		summary = log[max(0, len(log)-600):]
	}
	summary = strings.TrimRight(summary, "\n")
	if summary == "" {
		return "nsjail failed without a message"
	}
	return summary
}

// SignalName is the human-readable name of a signal, e.g. "Segmentation fault".
func SignalName(signal syscall.Signal) string {
	name := signal.String()
	return strings.ToUpper(name[:1]) + name[1:]
}

func internalError(format string, args ...any) Result {
	return Result{Status: InternalError, Error: fmt.Sprintf(format, args...)}
}

// openStreams opens the files for the standard streams; nil is /dev/null.
func openStreams(spec RunSpec) (files [3]*os.File, err error) {
	open := func(path string, flags int) (*os.File, error) {
		if path == "" {
			return nil, nil
		}
		return os.OpenFile(path, flags, 0o600)
	}
	write := os.O_WRONLY | os.O_CREATE | os.O_TRUNC
	if spec.StdinFile != nil {
		files[0] = spec.StdinFile
	} else if files[0], err = open(spec.Stdin, os.O_RDONLY); err != nil {
		return files, err
	}
	if spec.StdoutFile != nil {
		files[1] = spec.StdoutFile
	} else if files[1], err = open(spec.Stdout, write); err != nil {
		closeAll(files[:])
		return files, err
	}
	// stdout and stderr to one file share a file description, so they interleave.
	if spec.StdoutFile == nil && spec.Stderr != "" && spec.Stderr == spec.Stdout {
		files[2] = files[1]
	} else {
		files[2], err = open(spec.Stderr, write)
	}
	if err != nil {
		closeAll(files[:])
	}
	return files, err
}

func closeAll(files []*os.File) {
	for _, file := range files {
		if file != nil {
			_ = file.Close()
		}
	}
}

// readAll reads a pipe to its end in the background.
func readAll(pipe *os.File) <-chan string {
	text := make(chan string, 1)
	go func() {
		data, _ := io.ReadAll(pipe)
		text <- string(data)
	}()
	return text
}

// Run runs spec's program to completion in a fresh jail.
func (s *Sandbox) Run(spec RunSpec) Result {
	if len(spec.Argv) == 0 {
		return internalError("empty argv")
	}
	streams, err := openStreams(spec)
	if err != nil {
		return internalError("cannot open the standard streams: %v", err)
	}
	defer closeAll(streams[:])
	statusRead, statusWrite, err := os.Pipe()
	if err != nil {
		return internalError("pipe: %v", err)
	}
	defer statusRead.Close()
	logRead, logWrite, err := os.Pipe()
	if err != nil {
		statusWrite.Close()
		return internalError("pipe: %v", err)
	}
	defer logRead.Close()

	args := s.args(spec, os.Geteuid(), os.Getegid())
	command := exec.Command(args[0], args[1:]...)
	// Only files that exist: a nil *os.File in the interface would pass a
	// closed descriptor, where exec.Cmd otherwise opens /dev/null.
	if streams[0] != nil {
		command.Stdin = streams[0]
	}
	if streams[1] != nil {
		command.Stdout = streams[1]
	}
	if streams[2] != nil {
		command.Stderr = streams[2]
	}
	command.ExtraFiles = []*os.File{statusWrite, logWrite} // statusFd, logFd
	// nsjail clears the environment for the jail; it needs none itself.
	command.Env = []string{}
	// If the judge dies, nsjail dies, and with it the whole jail. Linux sends
	// this when the thread that started nsjail exits, so this goroutine must
	// never lock its OS thread.
	command.SysProcAttr = &syscall.SysProcAttr{Pdeathsig: syscall.SIGKILL}

	started := time.Now()
	err = command.Start()
	statusWrite.Close()
	logWrite.Close()
	// The sandbox gives up its copies at once: a jail whose peer has exited
	// must see end-of-file, not wait on an end the judge still holds.
	for _, file := range []*os.File{spec.StdinFile, spec.StdoutFile} {
		if file != nil {
			_ = file.Close()
		}
	}
	if err != nil {
		return internalError("cannot execute %s: %v", args[0], err)
	}
	// Both pipes are drained while the jail runs, so neither can fill up and stall it.
	statusText, logText := readAll(statusRead), readAll(logRead)
	exited := make(chan struct{})
	go func() {
		_ = command.Wait()
		close(exited)
	}()

	timer := time.NewTimer(time.Duration(spec.Limits.WallMs) * time.Millisecond)
	defer timer.Stop()
	timedOut := false
	select {
	case <-exited:
	case <-timer.C:
		timedOut = true
		s.stop(command, exited)
	}
	wallMs := time.Since(started).Milliseconds()

	deadline := time.Now().Add(pipeGrace)
	_ = statusRead.SetReadDeadline(deadline)
	_ = logRead.SetReadDeadline(deadline)
	var result Result
	if r, ok := parseReport(<-statusText); ok {
		result = classify(r, spec.Limits, timedOut, s.settings.MemoryCgroup != nil, pastOutput(spec))
	} else {
		killed := command.ProcessState.ExitCode() == killedStatus
		result = classifyUnreported(killed, timedOut, <-logText, spec.Limits, s.settings.MemoryCgroup != nil)
	}
	result.WallMs = wallMs
	return result
}

// stop stops nsjail, which takes the jail with it (its children die with the
// PID namespace). SIGTERM first: nsjail then kills the jail itself and
// removes the jail's cgroup. SIGKILL if it has not exited after a grace
// period, and then the judge removes the cgroup nsjail left behind.
func (s *Sandbox) stop(command *exec.Cmd, exited <-chan struct{}) {
	_ = command.Process.Signal(syscall.SIGTERM)
	select {
	case <-exited:
		return
	case <-time.After(terminateGrace):
	}
	_ = command.Process.Kill()
	<-exited
	if s.settings.MemoryCgroup != nil {
		cgroup.RemoveJailCgroups(s.settings.MemoryCgroup)
	}
}
