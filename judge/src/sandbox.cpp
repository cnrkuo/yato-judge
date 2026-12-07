#include "sandbox.hpp"

#include <algorithm>
#include <array>
#include <cerrno>
#include <chrono>
#include <cstring>
#include <filesystem>
#include <optional>
#include <string>
#include <string_view>
#include <utility>

#include <fcntl.h>
#include <poll.h>
#include <sys/mman.h>
#include <sys/prctl.h>
#include <sys/resource.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <sys/wait.h>
#include <unistd.h>
#include <csignal>

#include "common.hpp"

namespace judge::sandbox {
namespace {

namespace fs = std::filesystem;
using Clock = std::chrono::steady_clock;

Settings g_settings;

/** Where things appear inside the jail. */
constexpr const char* kBox = "/box";
constexpr const char* kInitPath = "/.yato-init";
/** File descriptor number the init's report arrives on, inside and outside the jail. */
constexpr int kStatusFd = 3;
/** nsjail logs to this descriptor; the judge reads it only when something failed. */
constexpr int kLogFd = 4;
/** nsjail reads `kNsjailConfig` from this descriptor. */
constexpr int kConfigFd = 5;
/**
 * What nsjail takes from a config file rather than its flags. Release 3.6
 * multiplies `--rlimit_stack inf` into a finite 16 EiB, which glibc would
 * then reserve for every new thread. Unlimited, the main thread grows its
 * stack within the memory limit, and threads get glibc's small default.
 */
constexpr std::string_view kNsjailConfig = "rlimit_stack_type: INF\n";
/** How nsjail reports a jail it had to kill (shell convention: 128 + signal). */
constexpr int kKilledStatus = 128 + SIGKILL;
/**
 * Room a memory cgroup leaves above the memory limit: the init, page tables
 * and the program's page cache are charged to the cgroup too. (The private
 * /tmp is charged as well and is added on top.)
 */
constexpr std::int64_t kCgroupHeadroomKb = 32768;
/** How long nsjail gets to stop a jail cleanly before it is killed. */
constexpr std::int64_t kTerminateGraceMs = 1000;
/** Inside uid/gid when the judge is not root (any id works; only one can be mapped). */
constexpr unsigned kUnprivilegedId = 1000;

/** What the init writes to `kStatusFd` once the program has ended. */
struct ExitReport {
  int status;
  struct rusage usage;
};

/**
 * Seccomp rules both policies share, in nsjail's Kafel language. Namespaces,
 * the user ids and file systems are what keep a program in; these kill on
 * the system calls that have no business in a jail, which is also what the
 * "Restricted Function" verdict reports. Kafel spells some calls as the
 * kernel does: `umount` (166), `newfstat`, `newuname`, `sendfile64`.
 */
constexpr const char* kRestricted =
    "  KILL_PROCESS {"
    "    ptrace, process_vm_readv, process_vm_writev, mount, umount, pivot_root, chroot, unshare, setns,"
    "    bpf, perf_event_open, userfaultfd, io_uring_setup, kexec_load, init_module, finit_module,"
    "    delete_module, reboot, swapon, swapoff, acct, keyctl, add_key, request_key, open_by_handle_at,"
    "    settimeofday, clock_settime, sethostname, setdomainname,"
    // clone() creating any namespace (CLONE_NEWNS|NEWCGROUP|NEWUTS|NEWIPC|NEWUSER|NEWPID|NEWNET).
    "    clone { (clone_flags & 0x7e020000) != 0 }"
    "  },"
    // Runtimes probe these and cope with failure, so fail softly.
    "  ERRNO(1) { socket, socketpair },"
    // glibc falls back to clone(), whose flags the rules can inspect.
    "  ERRNO(38) { clone3 }";

// System calls x86-64 has beside their *at and newer forms, which glibc
// still uses there; other architectures do not have them at all.
#if defined(__x86_64__)
constexpr const char* kLegacyCalls =
    "    open, newstat, newlstat, access, readlink, unlink, mkdir, rmdir, rename, pipe, dup2, poll, select,"
    "    fork, vfork, time, alarm, pause, getpgrp, arch_prctl,";
#else
constexpr const char* kLegacyCalls = "";
#endif

/**
 * Everything else a build may do: compilers, linkers and checkers are
 * trusted toolchains, and fork, exec and probe freely.
 */
std::string build_policy() {
  return std::string("POLICY build {") + kRestricted + "} USE build DEFAULT ALLOW";
}

/**
 * Only what solutions need, as traced from programs in every language the
 * judge runs (threads, the clock, randomness, much memory, crashes) and the
 * init around them. Anything else fails with ENOSYS, as on a kernel without
 * it, which runtimes cope with. Left out on purpose: sched_setaffinity,
 * which would undo --max_cpus.
 */
std::string solution_policy() {
  return std::string("POLICY solution {") + kRestricted +
         ","
         "  ALLOW {"
         "    read, write, readv, writev, pread64, pwrite64, lseek, close, dup, dup3, pipe2, fcntl,"
         "    ppoll, pselect6, sendfile64, splice, copy_file_range, fadvise64, ftruncate, fsync, fdatasync,"
         "    openat, newfstatat, newfstat, statx, statfs, fstatfs, faccessat, faccessat2, readlinkat,"
         "    getcwd, getdents64, chdir, fchdir, umask, unlinkat, mkdirat, renameat, renameat2,"
         "    brk, mmap, munmap, mremap, mprotect, madvise,"
         "    execve, exit, exit_group, wait4, waitid, kill, tgkill, tkill,"
         "    getpid, getppid, gettid, getuid, geteuid, getgid, getegid, getgroups, getpgid, setpgid,"
         "    getrlimit, prlimit64, getrusage, sched_getaffinity, sched_yield, newuname, sysinfo,"
         "    set_tid_address, set_robust_list, rseq, futex, getrandom,"
         "    nanosleep, clock_nanosleep, clock_gettime, clock_getres, gettimeofday, setitimer, getitimer,"
         "    rt_sigaction, rt_sigprocmask, rt_sigreturn, rt_sigsuspend, rt_sigpending, rt_sigtimedwait,"
         "    sigaltstack, restart_syscall," +
         kLegacyCalls +
         // Threads and plain processes; namespaces are killed above.
         "    clone { (clone_flags & 0x7e020000) == 0 },"
         // Terminal checks (TCGETS, TIOCGWINSZ) and close-on-exec (FIONCLEX, FIOCLEX).
         "    ioctl { cmd == 0x5401 || cmd == 0x5413 || cmd == 0x5450 || cmd == 0x5451 },"
         // PR_GET_DUMPABLE, PR_SET_DUMPABLE (the init), PR_SET_NAME, PR_GET_NAME, PR_CAPBSET_READ.
         "    prctl { option == 3 || option == 4 || option == 15 || option == 16 || option == 23 }"
         "  }"
         "} USE solution DEFAULT ERRNO(38)";
}

/**
 * Writes to `fd` from a child process that is about to exit; a failure cannot
 * be reported anywhere, so it is deliberately ignored.
 */
void write_best_effort(int fd, const void* data, std::size_t size) {
  [[maybe_unused]] const ssize_t written = ::write(fd, data, size);
}

void write_best_effort(int fd, std::string_view text) {
  write_best_effort(fd, text.data(), text.size());
}

std::string mib(std::int64_t kb) {
  return std::to_string(std::max<std::int64_t>(1, (kb + 1023) / 1024));
}

std::int64_t to_ms(const timeval& tv) {
  return static_cast<std::int64_t>(tv.tv_sec) * 1000 + tv.tv_usec / 1000;
}

/** The parts of the host filesystem a program may see, all read-only. */
void add_system_mounts(std::vector<std::string>& args) {
  args.insert(args.end(), {"--bindmount_ro", "/usr"});
  // Merged-/usr systems link /bin, /lib… into /usr; older ones have real directories.
  for (const char* top : {"/bin", "/sbin", "/lib", "/lib32", "/lib64", "/libx32"}) {
    std::error_code error;
    const auto status = fs::symlink_status(top, error);
    if (error) continue;
    if (fs::is_symlink(status)) {
      args.insert(args.end(), {"--symlink", fs::read_symlink(top).string() + ":" + top});
    } else if (fs::is_directory(status)) {
      args.insert(args.end(), {"--bindmount_ro", top});
    }
  }
  // The linker cache, and /etc/alternatives which python3, gcc and g++ resolve through.
  for (const char* path : {"/etc/ld.so.cache", "/etc/alternatives"}) {
    if (fs::exists(path)) args.insert(args.end(), {"--bindmount_ro", path});
  }
  args.insert(args.end(),
              {"--bindmount", "/dev/null", "--bindmount_ro", "/dev/zero", "--bindmount_ro", "/dev/urandom"});
}

/**
 * Runtimes reserve far more address space than they touch, so the memory
 * verdict never comes from this limit. With a memory cgroup there is none:
 * an allocation only counts once it is used. Without one, a loose limit is
 * the only backstop.
 */
std::string address_space_limit(const Limits& limits) {
  return g_settings.memory_cgroup ? "inf" : mib(limits.memory_kb * 2 + 65536);
}

/** A hard memory limit for the jail, enforced by the kernel. Swap is not an escape. */
void add_memory_cgroup(std::vector<std::string>& args, const Limits& limits) {
  const auto& cgroup = g_settings.memory_cgroup;
  if (!cgroup) return;
  const std::string bytes = std::to_string((limits.memory_kb + limits.tmp_kb + kCgroupHeadroomKb) * 1024);
  if (cgroup->version == 2) {
    args.insert(args.end(), {"--use_cgroupv2", "--cgroupv2_mount", cgroup->path, "--cgroup_mem_max", bytes});
    if (cgroup->limits_swap) args.insert(args.end(), {"--cgroup_mem_swap_max", "0"});
  } else {
    args.insert(args.end(), {"--cgroup_mem_mount", cgroup->v1_mount, "--cgroup_mem_parent", cgroup->v1_parent,
                             "--cgroup_mem_max", bytes});
    if (cgroup->limits_swap) args.insert(args.end(), {"--cgroup_mem_memsw_max", bytes});
  }
}

std::vector<std::string> nsjail_args(const RunSpec& spec) {
  const Limits& limits = spec.limits;
  const bool root = ::geteuid() == 0;
  const std::string uid = root ? std::to_string(g_settings.run_uid) : std::to_string(kUnprivilegedId);
  const std::string gid = root ? std::to_string(g_settings.run_gid) : std::to_string(kUnprivilegedId);
  const std::string outer_uid = root ? uid : std::to_string(::geteuid());
  const std::string outer_gid = root ? gid : std::to_string(::getegid());

  // Flag/value pairs share a line.
  // clang-format off
  std::vector<std::string> args = {
      // A config file resets every flag before it.
      g_settings.nsjail, "--config", "/proc/self/fd/" + std::to_string(kConfigFd),
      "--mode", "o",
      "--log_fd", std::to_string(kLogFd),
      // nsjail lowers priority by default; judged timings must not depend on it.
      "--nice_level", "0",
      "--hostname", "judge",
      "--user", uid + ":" + outer_uid + ":1",
      "--group", gid + ":" + outer_gid + ":1",
      // nsjail's own defaults (4 GiB, 600 s, 1 MiB files, 32 files) are all replaced.
      "--rlimit_as", address_space_limit(limits),
      // One-second granularity; the exact CPU limit is judged from the usage report.
      "--rlimit_cpu", std::to_string((limits.cpu_ms + 999) / 1000 + 1),
      "--rlimit_fsize", mib(limits.output_kb),
      "--rlimit_nofile", "256",
      "--rlimit_nproc", std::to_string(limits.max_processes),
      "--rlimit_core", "0",
      // Backstop only: the judge kills the jail itself at the exact wall-clock limit.
      "--time_limit", std::to_string((limits.wall_ms + 999) / 1000 + 1),
      "--pass_fd", std::to_string(kStatusFd),
  };
  // clang-format on
  if (spec.single_cpu) args.insert(args.end(), {"--max_cpus", "1"});
  args.insert(args.end(),
              {"--seccomp_string", spec.syscalls == SyscallPolicy::Build ? build_policy() : solution_policy()});

  add_memory_cgroup(args, limits);
  add_system_mounts(args);
  args.insert(args.end(), {"--mount", "none:/tmp:tmpfs:size=" + std::to_string(limits.tmp_kb * 1024)});
  args.insert(args.end(), {spec.readonly_cwd ? "--bindmount_ro" : "--bindmount", spec.cwd + ":" + kBox, "--cwd", kBox});
  args.insert(args.end(), {"--bindmount_ro", g_settings.init + ":" + kInitPath});
  for (const auto& variable : spec.env) args.insert(args.end(), {"--env", variable});

  args.insert(args.end(), {"--", kInitPath, kInitFlag, std::to_string(kStatusFd)});
  args.insert(args.end(), spec.argv.begin(), spec.argv.end());
  return args;
}

/** Child side of fork(): wire up descriptors and exec nsjail. Never returns. */
[[noreturn]] void exec_nsjail(const RunSpec& spec, std::vector<std::string>& args, int status_fd, int log_fd) {
  // If the judge dies, nsjail dies, and with it the whole jail.
  ::prctl(PR_SET_PDEATHSIG, SIGKILL);
  const auto open_or_null = [](const std::string& path, int flags) {
    return ::open(path.empty() ? "/dev/null" : path.c_str(), flags | O_CLOEXEC, 0600);
  };
  const int in = open_or_null(spec.stdin_path, O_RDONLY);
  const int out = open_or_null(spec.stdout_path, O_WRONLY | O_CREAT | O_TRUNC);
  // stdout and stderr to one file share a file description, so they interleave.
  const int err = !spec.stderr_path.empty() && spec.stderr_path == spec.stdout_path
                      ? ::dup(out)
                      : open_or_null(spec.stderr_path, O_WRONLY | O_CREAT | O_TRUNC);
  if (in < 0 || out < 0 || err < 0) {
    write_best_effort(log_fd, "cannot open the standard streams\n");
    ::_exit(kExitSetupFailed);
  }
  int config_fd = ::memfd_create("nsjail-config", MFD_CLOEXEC);
  if (config_fd < 0 ||
      ::write(config_fd, kNsjailConfig.data(), kNsjailConfig.size()) != static_cast<ssize_t>(kNsjailConfig.size())) {
    write_best_effort(log_fd, "cannot write nsjail's config\n");
    ::_exit(kExitSetupFailed);
  }
  // Lift the descriptors clear of 0–5 first, so no dup2 below overwrites a source.
  status_fd = ::fcntl(status_fd, F_DUPFD_CLOEXEC, 10);
  log_fd = ::fcntl(log_fd, F_DUPFD_CLOEXEC, 10);
  config_fd = ::fcntl(config_fd, F_DUPFD_CLOEXEC, 10);
  if (status_fd < 0 || log_fd < 0 || config_fd < 0 || ::dup2(in, 0) < 0 || ::dup2(out, 1) < 0 || ::dup2(err, 2) < 0 ||
      ::dup2(status_fd, kStatusFd) < 0 || ::dup2(log_fd, kLogFd) < 0 || ::dup2(config_fd, kConfigFd) < 0) {
    ::_exit(kExitSetupFailed);
  }
  std::vector<char*> argv;
  argv.reserve(args.size());
  for (auto& arg : args) argv.push_back(arg.data());
  argv.push_back(nullptr);
  // nsjail clears the environment for the jail; only PATH matters here, to find nsjail.
  ::execvp(argv[0], argv.data());
  const std::string message = "cannot execute " + args[0] + ": " + std::strerror(errno) + "\n";
  write_best_effort(kLogFd, message);
  ::_exit(kExitCannotExecute);
}

/** Waits up to `timeout_ms` for `pid`; true when it exited. */
bool wait_for_exit(pid_t pid, std::int64_t timeout_ms, int& status) {
  const auto deadline = Clock::now() + std::chrono::milliseconds(timeout_ms);
  const int pidfd = static_cast<int>(::syscall(SYS_pidfd_open, pid, 0));
  bool exited = false;
  for (;;) {
    const pid_t done = ::waitpid(pid, &status, WNOHANG);
    if (done == pid) {
      exited = true;
      break;
    }
    if (done < 0 && errno != EINTR) break;
    const auto left = std::chrono::duration_cast<std::chrono::milliseconds>(deadline - Clock::now()).count();
    if (left <= 0) break;
    if (pidfd >= 0) {
      struct pollfd pfd {
        pidfd, POLLIN, 0
      };
      ::poll(&pfd, 1, static_cast<int>(std::min<long long>(left, 1000)));
    } else {
      ::usleep(1000);
    }
  }
  if (pidfd >= 0) ::close(pidfd);
  return exited;
}

std::string read_all(int fd) {
  std::string data;
  char buffer[4096];
  for (ssize_t n; (n = ::read(fd, buffer, sizeof buffer)) > 0;) data.append(buffer, static_cast<std::size_t>(n));
  return data;
}

/** The error lines of nsjail's log ("[E]" / "[F]"), or its tail. */
std::string summarize_log(const std::string& log) {
  std::string errors;
  std::size_t start = 0;
  while (start < log.size()) {
    const std::size_t end = std::min(log.find('\n', start), log.size());
    const std::string line = log.substr(start, end - start);
    if (line.starts_with("[E]") || line.starts_with("[F]") || line.find("cannot") != std::string::npos) {
      errors += line + "\n";
    }
    start = end + 1;
  }
  if (errors.empty()) errors = log.size() > 600 ? log.substr(log.size() - 600) : log;
  while (!errors.empty() && errors.back() == '\n') errors.pop_back();
  return errors.empty() ? "nsjail failed without a message" : errors;
}

class UniqueFd {
 public:
  explicit UniqueFd(int fd = -1) : fd_(fd) {}
  UniqueFd(const UniqueFd&) = delete;
  UniqueFd& operator=(const UniqueFd&) = delete;
  UniqueFd(UniqueFd&& other) noexcept : fd_(std::exchange(other.fd_, -1)) {}
  UniqueFd& operator=(UniqueFd&& other) noexcept {
    if (this != &other) {
      reset();
      fd_ = std::exchange(other.fd_, -1);
    }
    return *this;
  }
  ~UniqueFd() { reset(); }

  [[nodiscard]] int get() const { return fd_; }
  void reset() {
    if (fd_ >= 0) ::close(fd_);
    fd_ = -1;
  }

 private:
  int fd_;
};

struct Pipe {
  UniqueFd read;
  UniqueFd write;
};

/** A close-on-exec pipe, or nothing when the system is out of descriptors. */
std::optional<Pipe> make_pipe() {
  std::array<int, 2> fds{};
  if (::pipe2(fds.data(), O_CLOEXEC) != 0) return std::nullopt;
  return Pipe{UniqueFd(fds[0]), UniqueFd(fds[1])};
}

RunResult internal_error(std::string error) {
  RunResult result;
  result.error = std::move(error);
  return result;
}

/**
 * Stops nsjail, which takes the jail with it (its children die with the PID
 * namespace). SIGTERM first: nsjail then kills the jail itself and removes
 * the jail's cgroup. SIGKILL if it has not exited after a grace period, and
 * then the judge removes the cgroup nsjail left behind.
 */
int kill_and_reap(pid_t pid) {
  ::kill(pid, SIGTERM);
  int status = 0;
  if (wait_for_exit(pid, kTerminateGraceMs, status)) return status;
  ::kill(pid, SIGKILL);
  while (::waitpid(pid, &status, 0) < 0 && errno == EINTR) {
  }
  if (g_settings.memory_cgroup) cgroup::remove_jail_cgroups(*g_settings.memory_cgroup);
  return status;
}

/** Judges a run the init reported on: usage against the limits, then how it ended. */
RunResult classify(const ExitReport& report, const Limits& limits, bool timed_out) {
  const bool memory_cgroup = g_settings.memory_cgroup.has_value();
  RunResult result;
  result.cpu_ms = to_ms(report.usage.ru_utime) + to_ms(report.usage.ru_stime);
  result.memory_kb = report.usage.ru_maxrss;
  if (WIFEXITED(report.status)) result.exit_code = WEXITSTATUS(report.status);
  if (WIFSIGNALED(report.status)) result.signal = WTERMSIG(report.status);

  if (timed_out || result.cpu_ms > limits.cpu_ms || result.signal == SIGXCPU) {
    result.status = Status::TimeLimit;
  } else if (result.memory_kb > limits.memory_kb) {
    result.status = Status::MemoryLimit;
  } else if (result.signal == SIGXFSZ) {
    result.status = Status::OutputLimit;
  } else if (result.signal == SIGSYS) {
    result.status = Status::Restricted;
  } else if (WIFSIGNALED(report.status)) {
    // SIGKILL is the hard RLIMIT_CPU limit when it came in just under the
    // measured limit. Otherwise, with a memory cgroup, it is the kernel's
    // OOM killer: no other process in the jail sends SIGKILL (short of the
    // program killing itself). Any other signal is a crash.
    const bool killed = result.signal == SIGKILL;
    if (killed && result.cpu_ms + 1000 >= limits.cpu_ms) {
      result.status = Status::TimeLimit;
    } else if (killed && memory_cgroup) {
      result.status = Status::MemoryLimit;
    } else {
      result.status = Status::Signaled;
    }
  } else {
    result.status = Status::Exited;
  }
  return result;
}

/**
 * Judges a run without a report: the program never finished under the init,
 * because the jail was killed — at the wall-clock limit, or by the OOM
 * killer, which may pick the init — or could not be set up.
 */
RunResult classify_unreported(int nsjail_status, bool timed_out, const std::string& log, const Limits& limits) {
  const bool killed = WIFEXITED(nsjail_status) && WEXITSTATUS(nsjail_status) == kKilledStatus;
  const bool time_limit = timed_out || log.find("time limit") != std::string::npos;
  if (killed && !time_limit && g_settings.memory_cgroup) {
    RunResult result;
    result.status = Status::MemoryLimit;
    result.memory_kb = limits.memory_kb;
    return result;
  }
  if (time_limit || killed) {
    RunResult result;
    result.status = Status::TimeLimit;
    result.cpu_ms = limits.cpu_ms;
    return result;
  }
  return internal_error(summarize_log(log));
}

}  // namespace

void configure(const Settings& settings) {
  g_settings = settings;
}

RunResult run(const RunSpec& spec) {
  if (spec.argv.empty()) return internal_error("empty argv");
  if (g_settings.init.empty()) return internal_error("sandbox::configure() was not called");

  // nsjail's log is a few dozen lines, far below a pipe's capacity, so it
  // is read after the run instead of concurrently.
  std::optional<Pipe> status_pipe = make_pipe();
  std::optional<Pipe> log_pipe = make_pipe();
  if (!status_pipe || !log_pipe) return internal_error(std::string("pipe2: ") + std::strerror(errno));
  std::vector<std::string> args = nsjail_args(spec);

  const auto started = Clock::now();
  const pid_t pid = ::fork();
  if (pid < 0) return internal_error(std::string("fork: ") + std::strerror(errno));
  if (pid == 0) exec_nsjail(spec, args, status_pipe->write.get(), log_pipe->write.get());
  status_pipe->write.reset();
  log_pipe->write.reset();

  int status = 0;
  const bool timed_out = !wait_for_exit(pid, spec.limits.wall_ms, status);
  if (timed_out) status = kill_and_reap(pid);
  const auto wall_ms = std::chrono::duration_cast<std::chrono::milliseconds>(Clock::now() - started).count();

  ExitReport report{};
  const bool reported = ::read(status_pipe->read.get(), &report, sizeof report) == static_cast<ssize_t>(sizeof report);
  RunResult result = reported ? classify(report, spec.limits, timed_out)
                              : classify_unreported(status, timed_out, read_all(log_pipe->read.get()), spec.limits);
  result.wall_ms = wall_ms;
  return result;
}

int init_main(int argc, char** argv) {
  // <exe> --sandbox-init <fd> <program> [args…]
  if (argc < 4) return kExitInitFailed;
  const int report_fd = std::atoi(argv[2]);
  ::fcntl(report_fd, F_SETFD, FD_CLOEXEC);
  // The program runs as this process's uid. Were this process dumpable, the
  // program could open /proc/1/fd/<report_fd> and write a report of its own
  // before this one. (exec makes the program dumpable again; that is fine.)
  if (::prctl(PR_SET_DUMPABLE, 0) != 0) return kExitInitFailed;

  const pid_t child = ::fork();
  if (child < 0) return kExitInitFailed;
  if (child == 0) {
    ::execvp(argv[3], argv + 3);
    const std::string message = std::string("cannot execute ") + argv[3] + ": " + std::strerror(errno) + "\n";
    write_best_effort(STDERR_FILENO, message);
    ::_exit(kExitCannotExecute);
  }
  // As PID 1 this process also inherits every orphan, reaped here as they
  // come. The program's own status is the run's.
  ExitReport report{};
  for (;;) {
    int status = 0;
    const pid_t reaped = ::wait(&status);
    if (reaped == child) {
      report.status = status;
      break;
    }
    if (reaped < 0 && errno != EINTR) return kExitInitFailed;
  }
  // Whatever the program leaves running goes down with it, and everything is
  // reaped before usage is read: CPU time and memory of processes the program
  // never waited for count too, or a solution could hand its work to such
  // processes and report almost none of it.
  ::kill(-1, SIGKILL);
  while (::wait(nullptr) > 0 || errno == EINTR) {
  }
  ::getrusage(RUSAGE_CHILDREN, &report.usage);
  write_best_effort(report_fd, &report, sizeof report);
  return 0;
}

std::string signal_name(int signal) {
  const char* name = ::strsignal(signal);
  return name ? name : "Unknown signal";
}

}  // namespace judge::sandbox
