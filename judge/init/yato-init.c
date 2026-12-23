/*
 * PID 1 inside every jail:
 * `yato-init --sandbox-init <fd> [--ignore-sigpipe] <program> [args...]`.
 *
 * With --ignore-sigpipe the program starts with SIGPIPE ignored, which exec
 * keeps: writing to a pipe nobody reads any more fails instead of killing it.
 *
 * Runs the program as its child, reaps every process, and writes one line to
 * <fd> once the program has ended:
 *
 *     <wait status> <user CPU µs> <system CPU µs> <peak RSS KiB>\n
 *
 * The program must not be PID 1 itself: the kernel ignores most signals to a
 * PID 1, which would turn an output-limit kill (SIGXFSZ) into a plain exit.
 * This stays C, linked statically: the jail's seccomp policy, process limit
 * and single CPU apply to this process too, and the Go runtime fits none of them.
 */
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/prctl.h>
#include <sys/resource.h>
#include <sys/wait.h>
#include <unistd.h>

/* Exit statuses the sandbox itself produces, following the shell's conventions. */
enum { EXIT_INIT_FAILED = 125, EXIT_CANNOT_EXECUTE = 127 };

int main(int argc, char** argv) {
  if (argc < 4 || strcmp(argv[1], "--sandbox-init") != 0) return EXIT_INIT_FAILED;
  char* end = NULL;
  const long report_fd = strtol(argv[2], &end, 10);
  if (*argv[2] == '\0' || *end != '\0' || report_fd < 0 || fcntl((int)report_fd, F_SETFD, FD_CLOEXEC) != 0) {
    return EXIT_INIT_FAILED;
  }
  /* The program runs as this process's uid. Were this process dumpable, the
   * program could open /proc/1/fd/<report_fd> and write a report of its own
   * before this one. (exec makes the program dumpable again; that is fine.) */
  if (prctl(PR_SET_DUMPABLE, 0) != 0) return EXIT_INIT_FAILED;

  char** program = argv + 3;
  const int ignore_sigpipe = strcmp(*program, "--ignore-sigpipe") == 0;
  if (ignore_sigpipe && *++program == NULL) return EXIT_INIT_FAILED;

  const pid_t child = fork();
  if (child < 0) return EXIT_INIT_FAILED;
  if (child == 0) {
    if (ignore_sigpipe) signal(SIGPIPE, SIG_IGN);
    execvp(program[0], program);
    dprintf(STDERR_FILENO, "cannot execute %s: %s\n", program[0], strerror(errno));
    _exit(EXIT_CANNOT_EXECUTE);
  }
  /* As PID 1 this process also inherits every orphan, reaped here as they
   * come. The program's own status is the run's. */
  int status = 0;
  for (;;) {
    int reaped_status = 0;
    const pid_t reaped = wait(&reaped_status);
    if (reaped == child) {
      status = reaped_status;
      break;
    }
    if (reaped < 0 && errno != EINTR) return EXIT_INIT_FAILED;
  }
  /* Whatever the program leaves running goes down with it, and everything is
   * reaped before usage is read: CPU time and memory of processes the program
   * never waited for count too, or a solution could hand its work to such
   * processes and report almost none of it. */
  kill(-1, SIGKILL);
  while (wait(NULL) > 0 || errno == EINTR) {
  }
  struct rusage usage;
  getrusage(RUSAGE_CHILDREN, &usage);
  /* One write, far below PIPE_BUF, so the judge never sees half a report. */
  char line[128];
  const int length = snprintf(line, sizeof line, "%d %lld %lld %ld\n", status,
                              ((long long)usage.ru_utime.tv_sec * 1000000) + usage.ru_utime.tv_usec,
                              ((long long)usage.ru_stime.tv_sec * 1000000) + usage.ru_stime.tv_usec, usage.ru_maxrss);
  if (write((int)report_fd, line, (size_t)length) != length) return EXIT_INIT_FAILED;
  return 0;
}
