# Keeping untrusted code inside its box

## Intent

How an untrusted program runs without touching the machine: the jail's filesystem, its syscall filter, its memory and time bounds, and the small init that reports how the run ended. Readers need it when a verdict says RE, TLE, MLE or RF and they want to know what happened inside.

## Design decisions

**Every run gets a fresh jail.** nsjail builds the mount, PID, network, IPC, UTS, cgroup and user namespaces for each run, and nothing survives it. A program that wrote to /tmp or left processes behind dies with its jail. The judge also starts nsjail with a parent-death signal, so a judge that crashes takes every jail down with it instead of orphaning them.

**An interactive testcase runs two jails.** The submission and its interactor each get a jail of their own, and the only thing crossing between them is the bytes on two pipes. Neither program sees the other's files or memory, and each stays inside its own limits.

**The program never runs as PID 1 of its namespace.** yato-init is the PID 1, and the submission is its child. The kernel ignores most signals sent to PID 1, so a program that is PID 1 itself would turn an output-limit kill into a plain exit and look like a clean finish. The init also reaps orphans and reports the run's exact usage.

**The jail sees only the work directory and the system's /usr.** The filesystem is built from scratch: /usr and its merged-/usr links, the dynamic-linker cache, /etc/alternatives, three device nodes, a private tmpfs /tmp, and the task's box as /box. The testdata cache, the captured outputs, the judge's config and its token do not exist inside. There is no network and no other process.

**Solutions pass a narrow syscall whitelist.** The solution policy allows the calls traced from programs in every language the judge runs: threads, the clock, randomness, much memory and crashes included. Everything else fails with ENOSYS, the same failure a kernel without the call returns, which runtimes cope with. Creating a namespace or ptracing another process does more than fail. It kills the program, and that kill is the Restricted Function verdict.

**Toolchains run under a broader trusted policy.** Compilers, linkers, checkers and interactors are trusted code: the build policy allows everything except what would leave the jail. They fork and exec freely, which is why compilation uses every CPU while a solution run is pinned to one, keeping judged timings comparable across machines.

**Memory is kernel-enforced when a cgroup exists.** When the judge can prepare a cgroup v2 subtree, every jail gets a hard memory.max of the limit plus its private /tmp plus 32 MiB of headroom for the init, page tables and page cache, and swap is capped at zero so it is not an escape. At startup the judge proves the setup by running a trivial program through the jail, and when jails fail with the cgroup it releases it and carries on with rlimits only, saying why in the log. Without a cgroup the address-space rlimit is the only backstop, and a program exceeding its limit with one huge allocation may be judged RE instead of MLE.

**The judge runs as an unprivileged user with no capabilities.** The container starts as root only long enough to delegate a cgroup subtree, then drops to uid 10001 with every bounding and inherited capability stripped and no-new-privileges set. Submissions run as nobody inside their user namespaces, so even a complete jail escape lands on an account with no capabilities.

**Timings come from the init's report, not the wall clock.** The rlimits and nsjail's time limit are backstops rounded to whole seconds. The exact CPU limit is judged from the microsecond usage the init reports. The wall clock only kills jails that refuse to end. A TLE therefore measures CPU work, which stays fair on a busy machine, while a program that sleeps is caught by the wall-clock backstop.

**A program's input is a fresh copy for every run.** The judge copies the cached input into a new stdin file per testcase. Given the cache file itself, a program could reopen its standard input for writing through /proc and rewrite the input that checkers and later runs read, and without root the jail's uid owns the cache. A new file each time means nothing a previous run did to its copy carries over.

**Output past the limit still shows.** RLIMIT_FSIZE sits one MiB above the output limit, so a program that writes past it succeeds and the excess stays visible in the captured file, which is how the judge sees an Output Limit Exceeded. With the rlimit exactly at the limit the write would fail instead, and Python, which ignores SIGXFSZ, would exit with an unexplained error rather than the verdict.

## API walkthrough

### Running one program

**`Sandbox.Run`** runs a spec's program to completion in a fresh jail. It opens the stream files, creates two pipes (the init's status report on fd 3, nsjail's log on fd 4), starts nsjail, closes its own copies of any open stdin and stdout files the spec handed it — so a jail whose peer has exited sees end-of-file rather than waiting on an end the judge still holds — drains both pipes in the background so neither can fill up and stall the jail, and arms the wall-clock timer. When the run ends it reads the init's report and returns the classified `Result`: status, exit code, signal, CPU milliseconds, wall milliseconds and peak memory.

**`RunSpec`** describes one run: the argv resolved inside the jail, the environment, the host directory that becomes /box, the host files for the three standard streams, the `Limits`, whether the box is read-only, and which syscall policy applies. `StdinFile` and `StdoutFile` stand in for the stdin and stdout paths: they are files the caller already opened, which is how two jails are joined by a pipe pair.

**`Limits`** bound one run. CPUMs is CPU time, user plus system. WallMs is real time and guards against sleeping programs. MemoryKb is peak resident memory. OutputKb bounds the stdout and stderr files, rounded up to whole MiB. MaxProcesses counts processes and threads at once. TmpKb sizes the private /tmp.

**`openStreams`** opens the files for the standard streams, and an empty spec path means /dev/null. An open stdin or stdout file on the spec is used as it stands instead of opening a path. stdout and stderr sent to one file share a file description, so the two interleave exactly as the program writes them.

**`stop`** ends a jail that ran past its wall-clock limit: SIGTERM first, so nsjail kills the jail and removes its cgroup, then SIGKILL after a one-second grace, then the judge removes any cgroup the killed jail left behind.

### Building the jail

**`args`** builds the nsjail command line: the uid and gid mappings for this run, nice level 0 so judged timings never depend on priority, the rlimits that replace every nsjail default, the seccomp policy string, the cgroup arguments when memory cgroups are on, the mounts, the environment, and finally the init path with the program's argv behind it.

**`systemMounts`** picks the read-only parts of the host the jail may see: /usr, plus /bin and /lib and their kind as symlinks or directories following the system's merged-/usr layout, the linker cache and /etc/alternatives which python3 and the compilers resolve through, and the device nodes /dev/null, /dev/zero and /dev/urandom.

**`restricted`** holds the seccomp rules both policies share: KILL_PROCESS for ptrace, the mount and namespace calls, bpf, module loading and clock setting, ERRNO(1) for socket and socketpair so runtimes probe them and cope, and ERRNO(38) for clone3, since glibc falls back to clone and its flags are inspectable.

**`solutionPolicy`** allows only what a solution needs, traced from programs in every language the judge runs: file I/O, memory mapping, execve, threads through clone without namespace flags, clocks, randomness, signals, and a few ioctls and prctls. One of the ioctls, FIONREAD, says how much waits in a pipe: Java asks before it reads one, and an interactive solution in Java could not read its input without the answer. Anything else fails with ENOSYS.

**`buildPolicy`** allows a trusted toolchain everything but the restricted set. Compilers and checkers fork, exec and probe freely, and they may use every CPU, which is what compilation gets.

### Reading how a run ended

**`yato-init`** is the PID 1 that reports the program's exact usage. A small C program, statically linked, that execs the submission as its child, waits for it, kills and reaps everything left, reads `getrusage(RUSAGE_CHILDREN)`, and writes one line to the passed descriptor: the wait status, user and system CPU microseconds, and the peak resident memory in KiB. The line goes in a single write far below PIPE_BUF, so the judge never sees half a report. Work handed to background processes still counts in the usage, or a solution could hand its work away and report almost none of it. The program is C rather than Go because the jail's seccomp policy, process limit and single CPU apply to the init too, and the Go runtime fits none of them. It sets PR_SET_DUMPABLE to 0 first, so the submission cannot forge a report through /proc.

**`parseReport`** reads that one line into a wait status and the usage numbers.

**`classify`** judges a reported run against its limits, in order: CPU past the limit or SIGXCPU means TLE, memory past the limit means MLE, SIGXFSZ means OLE, SIGSYS means the seccomp filter killed it (RF), SIGKILL just under the CPU limit means TLE, SIGKILL with a memory cgroup means the OOM killer fired (MLE), a file past the output limit means OLE, any other signal means RE, and a clean exit leaves the verdict to the checker. The runner then reads exit status 3 of a Java program as MLE, because that is how the JVM ends when its heap is full.

**`classifyUnreported`** judges a run whose init never reported, because the jail was killed or never came up: killed without a time limit under a cgroup means MLE, killed or timed out otherwise means TLE, and anything else means Judge Error with the error lines summarized from nsjail's log.

**`SignalName`** turns a signal number into the name RE messages show, so a crash reads "Killed by signal 11 (Segmentation fault)" instead of a bare number.

### Bounding memory

**`cgroup.Prepare`** sets up the judge's subtree under the cgroup root. It verifies the filesystem is cgroup v2 and that the memory controller is available, creates the judge's directory, moves itself into it when the no-internal-processes rule requires, enables the memory controller for children, and detects whether swap can be capped. nsjail then creates one child cgroup per jail, sets its limit, and removes it afterwards.

**`MemoryCgroup`** gives every jail a hard kernel memory limit: the problem's limit plus the private /tmp plus 32 MiB of headroom, charged to the kernel rather than guessed. Because the kernel enforces it, the address-space rlimit goes to infinity and an allocation counts only once the program uses it.

**`cgroup.RemoveJailCgroups`** cleans up the cgroups a killed jail left behind, retrying for up to a second because nsjail may have been mid-removal when it died.

**The entrypoint delegates a cgroup subtree before dropping privileges.** `docker-entrypoint.sh` runs as root only long enough to make /sys/fs/cgroup writable, create the judge's directory, move itself into it, enable the memory controller and hand the subtree to uid 10001. Every step is best effort with a warning, and a judge that cannot get a cgroup says so and falls back to rlimits.

### Laying out the work directory

**`prepare`** creates the work layout and saves the source in it: the root at 0711 so the jail's uid can traverse into the box but never into io, the box at 0755 as the program's working directory, and io at 0700 holding the stream files the program must never see. When the judge runs as root, the box is chowned to nobody so the compiler writes into it as an unprivileged uid.

**`build`** compiles the source inside the sandbox under the build policy, capturing the compiler's output to io/compile.log and turning a failed build into a Compile Error verdict that carries that output as its message.

**The box** is the program's read-only working directory at run time. It holds the compiled binary, and for problems with a checker it holds the checker's binary and the testcase files handed to it, one at a time.

**The io directory** holds the streams and stays out of the jail: the per-testcase stdin copy, the captured stdout and stderr, the compile log and the checker log. Nothing inside it is mounted into a run.