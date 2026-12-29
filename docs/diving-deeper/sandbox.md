# Keeping untrusted code inside its box

## Intent

This page explains how an untrusted program runs and cannot touch the machine. It covers the jail's filesystem, its syscall filter, its memory and time limits, and the small init that reports how the run ended. You need it when a verdict says RE, TLE, MLE or RF and you want to know what happened inside.

## Design decisions

**Every run has a fresh jail.** nsjail builds the mount, PID, network, IPC, UTS, cgroup and user namespaces for each run, and nothing survives it. If a program wrote to /tmp or left processes behind, all of that dies with its jail. The judge also starts nsjail with a parent-death signal. Thus a judge that crashes takes every jail with it and leaves no orphans.

**An interactive testcase runs two jails.** The submission and its interactor each have a jail of their own. Only the bytes on two pipes cross between them. Neither program sees the other's files or memory, and each stays inside its own limits.

**The program never runs as PID 1 of its namespace.** yato-init is the PID 1, and the submission is its child. The kernel ignores most signals to PID 1. If the program itself were PID 1, an output-limit kill would become a plain exit and look like a clean finish. The init also reaps orphans and reports the run's exact usage.

**The jail sees only the work directory and the system's /usr.** The judge builds the filesystem from scratch, with only these parts:

- /usr and its merged-/usr links
- the dynamic-linker cache
- /etc/alternatives
- three device nodes
- a private tmpfs /tmp
- the task's box as /box

The testdata cache, the captured outputs, the judge's config and its token do not exist inside. There is no network and no other process.

**Solutions pass a narrow syscall whitelist.** The solution policy allows the calls traced from programs in every language that the judge runs. The traces include threads, the clock, randomness, much memory and crashes. Other calls fail with ENOSYS, as on a kernel without the call, and runtimes cope with that. An attempt to create a namespace or to ptrace another process does more than fail. It kills the program, and that kill is the Restricted Function verdict.

**Toolchains run under a broader trusted policy.** Compilers, linkers, checkers and interactors are trusted code. The build policy allows everything except what would leave the jail. Toolchains fork and exec freely, so compilation uses every CPU. A solution run is pinned to one CPU, which keeps judged timings comparable across machines.

**The kernel enforces the memory limit when a cgroup exists.** If the judge can prepare a cgroup v2 subtree, every jail has a hard memory.max. This is the limit, plus the private /tmp, plus 32 MiB of headroom for the init, page tables and page cache. Swap is capped at zero, so it is not an escape.

At startup, the judge proves the setup with a trivial program in the jail. If jails fail with the cgroup, the judge releases it, continues with rlimits only, and says why in the log. Without a cgroup, the address-space rlimit is the only backstop. A program that exceeds its limit with one huge allocation may then be judged RE instead of MLE.

**The judge runs as an unprivileged user with no capabilities.** The container starts as root only long enough to delegate a cgroup subtree. Then it changes to uid 10001, strips every bounding and inherited capability, and sets no-new-privileges. Submissions also run as an unprivileged uid inside their user namespaces. Thus even a complete jail escape lands on an account with no capabilities.

**Timings come from the init's report, not the wall clock.** The rlimits and nsjail's time limit are backstops, rounded to whole seconds. The judge compares the exact CPU limit with the microsecond usage that the init reports. The wall clock only kills jails that refuse to end. Thus a TLE measures CPU work, which stays fair on a busy machine. The wall-clock backstop catches a program that sleeps.

**A program's input is a fresh copy for every run.** The judge copies the cached input into a new stdin file per testcase. If a program had the cache file itself, it could open its standard input again for writing through /proc. It could then change the input that checkers and later runs read, because without root the jail's uid owns the cache. With a new file each time, nothing that a previous run did to its copy stays.

**Output past the limit still shows.** RLIMIT_FSIZE is one MiB above the output limit. Thus a program that writes past the limit succeeds, and the excess stays visible in the captured file. This is how the judge sees an Output Limit Exceeded. With the rlimit exactly at the limit, the write would fail instead. Python ignores SIGXFSZ, so it would exit with an unexplained error and not with the verdict.

## API walkthrough

### Running one program

**`Sandbox.Run`** runs a spec's program to completion in a fresh jail:

1. It opens the stream files.
2. It creates two pipes: the init's status report on fd 3, and nsjail's log on fd 4.
3. It starts nsjail.
4. It closes its own copies of any open stdin and stdout files that the spec gave it. Thus a jail whose peer exited sees end-of-file, and does not wait on an end that the judge still holds.
5. It drains both pipes in the background, so that neither can fill and stall the jail.
6. It arms the wall-clock timer.

When the run ends, it reads the init's report and returns the classified `Result`: status, exit code, signal, CPU milliseconds, wall milliseconds and peak memory.

**`RunSpec`** describes one run:

- the argv, which resolves inside the jail
- the environment
- the host directory that becomes /box
- the host files for the three standard streams
- the `Limits`
- whether the box is read-only
- which syscall policy applies

`StdinFile` and `StdoutFile` replace the stdin and stdout paths. They are files that the caller already opened, and through them a pair of pipes joins two jails.

**`Limits`** bound one run:

- CPUMs is CPU time, user plus system.
- WallMs is real time, and guards against programs that sleep.
- MemoryKb is peak resident memory.
- OutputKb bounds the stdout and stderr files, rounded up to whole MiB.
- MaxProcesses counts processes and threads at once.
- TmpKb sizes the private /tmp.

**`openStreams`** opens the files for the standard streams. An empty path in the spec means /dev/null. If the spec has an open stdin or stdout file, the function uses that file as it is and does not open a path. If stdout and stderr go to one file, they share a file description. Thus the two interleave exactly as the program writes them.

**`stop`** ends a jail that ran past its wall-clock limit:

1. It sends SIGTERM, so that nsjail kills the jail and removes its cgroup.
2. It sends SIGKILL after a one-second grace.
3. The judge then removes any cgroup that the killed jail left behind.

### Building the jail

**`args`** builds the nsjail command line from these parts:

- the uid and gid mappings for this run
- nice level 0, so that judged timings never depend on priority
- the rlimits, which replace every nsjail default
- the seccomp policy string
- the cgroup arguments, when memory cgroups are on
- the mounts
- the environment
- the init path, with the program's argv behind it

**`systemMounts`** selects the read-only parts of the host that the jail may see:

- /usr
- /bin, /lib and their kind, as symlinks or directories, like the system's merged-/usr layout
- the linker cache
- /etc/alternatives, which python3 and the compilers resolve through
- the device nodes /dev/null, /dev/zero and /dev/urandom

**`restricted`** holds the seccomp rules that both policies share:

- KILL_PROCESS for ptrace, the mount and namespace calls, bpf, module loading and clock setting
- ERRNO(1) for socket and socketpair, so that runtimes can probe them and cope
- ERRNO(38) for clone3, because glibc then uses clone, whose flags the rules can inspect

**`solutionPolicy`** allows only what a solution needs, traced from programs in every language that the judge runs. This is file I/O, memory mapping, execve, threads through clone without namespace flags, clocks, randomness, signals, and a few ioctls and prctls. Anything else fails with ENOSYS.

One of the ioctls, FIONREAD, says how much waits in a pipe. Java asks this before it reads a pipe. Without the answer, an interactive solution in Java could not read its input.

**`buildPolicy`** allows a trusted toolchain everything except the restricted set. Compilers and checkers fork, exec and probe freely. The policy also lets them use every CPU, and compilation does so.

### Reading how a run ended

**`yato-init`** is the PID 1 that reports the program's exact usage. It is a small, statically linked C program:

1. It execs the submission as its child and waits for it.
2. It kills and reaps everything that is left.
3. It reads `getrusage(RUSAGE_CHILDREN)`.
4. It writes one line to the passed descriptor: the wait status, user and system CPU microseconds, and the peak resident memory in KiB.

The line goes in a single write, far below PIPE_BUF, so the judge never sees half a report. Work in background processes still counts in the usage. Otherwise, a solution could move its work there and report almost none of it.

The program is C and not Go, because the jail's seccomp policy, process limit and single CPU apply to the init too. The Go runtime fits none of them. The init sets PR_SET_DUMPABLE to 0 first, so the submission cannot forge a report through /proc.

**`parseReport`** reads that one line into a wait status and the usage numbers.

**`classify`** judges a reported run against its limits. The first match decides:

1. CPU time or real time past the limit, or SIGXCPU, means TLE.
2. Memory past the limit means MLE.
3. SIGXFSZ means OLE.
4. SIGSYS means that the seccomp filter killed the program (RF).
5. SIGKILL just under the CPU limit means TLE.
6. SIGKILL with a memory cgroup means that the OOM killer fired (MLE).
7. A file past the output limit means OLE.
8. Any other signal means RE.
9. A clean exit leaves the verdict to the checker.

The runner then reads exit status 3 of a Java program as MLE, because the JVM ends in that way when its heap is full.

**`classifyUnreported`** judges a run whose init never reported, because something killed the jail or the jail never started:

- A kill without a time limit, under a cgroup, means MLE.
- Any other kill, or a time limit, means TLE.
- Anything else means Judge Error, with a summary of the error lines from nsjail's log.

**`SignalName`** changes a signal number into the name that RE messages show. Thus a crash reads "Killed by signal 11 (Segmentation fault)" instead of a bare number.

### Bounding memory

**`cgroup.Prepare`** prepares the judge's subtree under the cgroup root:

1. It makes sure that the filesystem is cgroup v2 and that the memory controller is available.
2. It creates the judge's directory.
3. It moves itself into the directory when the no-internal-processes rule requires this.
4. It enables the memory controller for children.
5. It detects if swap can be capped.

nsjail then creates one child cgroup per jail, sets its limit, and removes it afterwards.

**`MemoryCgroup`** gives every jail a hard kernel memory limit: the problem's limit, plus the private /tmp, plus 32 MiB of headroom. The kernel does the accounting, so the judge does not guess. Because the kernel enforces the limit, the address-space rlimit goes to infinity. An allocation counts only when the program uses it.

**`cgroup.RemoveJailCgroups`** removes the cgroups that a killed jail left behind. It retries for up to a second, because nsjail may have been in the middle of the removal when it died.

**The entrypoint delegates a cgroup subtree before it drops privileges.** `docker-entrypoint.sh` runs as root only long enough to do these steps:

1. Make /sys/fs/cgroup writable.
2. Create the judge's directory.
3. Move itself into that directory.
4. Enable the memory controller.
5. Give the subtree to uid 10001.

Every step is best effort with a warning. A judge that cannot have a cgroup says so and uses rlimits instead.

### Laying out the work directory

**`prepare`** creates the work layout and saves the source in it:

- The root has mode 0711, so the jail's uid can traverse into the box but never into io.
- The box has mode 0755 and is the program's working directory.
- io has mode 0700 and holds the stream files that the program must never see.

When the judge runs as root, it gives the box to the user nobody, so the compiler writes there as an unprivileged uid.

**`build`** compiles the source inside the sandbox under the build policy. It captures the compiler's output to io/compile.log. A failed build becomes a Compile Error verdict that carries that output as its message.

**The box** is the program's read-only working directory at run time. It holds the compiled binary. A checker has its own box, which holds the checker's binary and the files of one testcase at a time.

**The io directory** holds the streams and stays out of the jail. It has the per-testcase stdin copy, the captured stdout and stderr, the compile log and the checker log. No run mounts anything inside it.
