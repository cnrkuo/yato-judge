// yato-judge is the judge machine daemon for YATO Judge.
//
// It asks the API for queued submissions (long polling: the API holds the
// request until one arrives), judges them in a sandbox and reports the
// per-testcase results. Any number of judges can serve one API; the queue
// hands each submission to exactly one of them.
package main

import (
	"context"
	"fmt"
	"io"
	"os"
	"os/signal"
	"path/filepath"
	"runtime/debug"
	"sort"
	"strings"
	"syscall"
	"time"

	"github.com/cnrkuo/yato-judge/judge/internal/api"
	"github.com/cnrkuo/yato-judge/judge/internal/cgroup"
	"github.com/cnrkuo/yato-judge/judge/internal/config"
	"github.com/cnrkuo/yato-judge/judge/internal/judge"
	"github.com/cnrkuo/yato-judge/judge/internal/logfile"
	"github.com/cnrkuo/yato-judge/judge/internal/runner"
	"github.com/cnrkuo/yato-judge/judge/internal/sandbox"
	"github.com/cnrkuo/yato-judge/judge/internal/worker"
)

// retryDelay is the wait after the API failed, before asking again.
const retryDelay = 3 * time.Second

type options struct {
	configPath string
	once       bool
}

// parseArgs reads the command line. When the program should exit instead
// of running, it returns false with the exit status.
func parseArgs(args []string, stderr io.Writer) (options, int, bool) {
	var parsed options
	for i := 0; i < len(args); i++ {
		switch {
		case args[i] == "--config" && i+1 < len(args):
			i++
			parsed.configPath = args[i]
		case args[i] == "--once":
			parsed.once = true
		default:
			fmt.Fprint(stderr, "Usage: yato-judge [--config FILE] [--once]\n"+
				"  --config FILE  JSON configuration (see config.example.json)\n"+
				"  --once         judge at most one submission, then exit\n"+
				"Environment: YATO_API_URL, YATO_JUDGE_TOKEN and YATO_CGROUP_ROOT override the file.\n")
			if args[i] == "--help" || args[i] == "-h" {
				return options{}, 0, false
			}
			return options{}, 2, false
		}
	}
	return parsed, 0, true
}

// prepareDirs creates the work and cache directories. Submissions traverse
// the work directory to reach their box; the cache holds the expected
// answers and is for the judge's eyes only.
func prepareDirs(workDir, cacheDir string) error {
	for dir, mode := range map[string]os.FileMode{workDir: 0o711, cacheDir: 0o700} {
		if err := os.MkdirAll(dir, mode); err != nil {
			return err
		}
		if err := os.Chmod(dir, mode); err != nil {
			return err
		}
	}
	return nil
}

// probe runs a trivial program through nsjail before accepting work. It
// catches a missing or broken nsjail, a kernel without user namespaces, and
// the classic misconfiguration where the jail cannot reach work_dir or the
// init (nsjail mounts them from inside a user namespace, so every parent
// directory must be searchable by the submissions' uid: chmod o+x).
func probe(box *sandbox.Sandbox, workDir string) error {
	// A directory of its own: other judges may share work_dir.
	dir, err := os.MkdirTemp(workDir, ".probe-*")
	if err != nil {
		return err
	}
	defer os.RemoveAll(dir)
	if err := os.Chmod(dir, 0o755); err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(dir, "probe"), []byte("ok\n"), 0o644); err != nil {
		return err
	}
	limits := sandbox.DefaultLimits()
	result := box.Run(sandbox.RunSpec{Argv: []string{"/bin/cat", "probe"}, Cwd: dir, ReadonlyCwd: true, Limits: limits})
	switch {
	case result.Status == sandbox.Exited && result.ExitCode == 0:
		return nil
	case result.Error != "":
		return fmt.Errorf("%s", result.Error)
	default:
		return fmt.Errorf("probe ended with status %d", result.ExitCode)
	}
}

// configureSandbox sets the sandbox up and checks it works, preferring a
// memory cgroup. When the cgroup cannot be prepared, or jails fail with it,
// the judge carries on with rlimits only and says why. The cgroup returned,
// if any, is the judge's to release; instance names it among the judges
// sharing the cgroup root.
func configureSandbox(cfg config.Config, instance string) (*sandbox.Sandbox, *cgroup.MemoryCgroup, error) {
	settings := sandbox.Settings{Nsjail: cfg.NsjailPath, Init: cfg.InitPath, RunUID: cfg.RunUID, RunGID: cfg.RunGID}
	withoutCgroup := "disabled in the configuration"
	if cfg.MemoryCgroup {
		memory, err := cgroup.Prepare(cfg.CgroupRoot, instance)
		if err != nil {
			withoutCgroup = err.Error()
		} else {
			settings.MemoryCgroup = memory
			box := sandbox.New(settings)
			if err := probe(box, cfg.WorkDir); err == nil {
				judge.Log("INFO", "sandbox: nsjail (%s), namespaces + seccomp + rlimits; memory: cgroup v2 (%s)", cfg.NsjailPath, memory.Path)
				return box, memory, nil
			} else {
				withoutCgroup = "jails failed with it: " + err.Error()
			}
			cgroup.Release(memory)
			settings.MemoryCgroup = nil
		}
	}
	box := sandbox.New(settings)
	if err := probe(box, cfg.WorkDir); err != nil {
		return nil, nil, err
	}
	judge.Log("INFO", "sandbox: nsjail (%s), namespaces + seccomp + rlimits", cfg.NsjailPath)
	judge.Log("WARN", "memory: address-space rlimit only, no memory cgroup (%s); a program that exceeds the limit "+
		"with one huge allocation may be judged RE instead of MLE", withoutCgroup)
	return box, nil, nil
}

// attachLog also writes the log, and any crash, to a file in dir until the
// returned detach is called. An empty dir writes no file.
func attachLog(dir string, maxBytes int64) (detach func()) {
	if dir == "" {
		return func() {}
	}
	stderr := judge.LogOutput
	file := &logfile.Writer{
		Dir:      dir,
		MaxBytes: maxBytes,
		// Straight to stderr: judge.Log would write to this file again.
		Warn: func(err error) {
			io.WriteString(stderr, judge.Line("WARN", "cannot write the log file: %v", err))
		},
		Opened: func(f *os.File) { debug.SetCrashOutput(f, debug.CrashOptions{}) },
	}
	// The file first: MultiWriter stops at the first writer that fails.
	judge.LogOutput = io.MultiWriter(file, stderr)
	// Opens the file now, so that a crash before the first line reaches it.
	file.Write(nil)
	return func() {
		judge.LogOutput = stderr
		debug.SetCrashOutput(nil, debug.CrashOptions{})
		file.Close()
	}
}

func run(args []string, getenv func(string) string) int {
	parsed, status, ok := parseArgs(args, os.Stderr)
	if !ok {
		return status
	}
	// The container's health check looks for this file. Files outlive a
	// restart, so the last start's goes before anything can fail.
	readyFile := getenv("YATO_READY_FILE")
	if readyFile != "" {
		os.Remove(readyFile)
	}
	cfg, err := config.Load(parsed.configPath, getenv)
	if err != nil {
		judge.Log("FATAL", "%v", err)
		return 1
	}
	// Deferred first, so detached after everything else has had its say.
	defer attachLog(cfg.LogDir, logfile.MaxBytes)()
	if err := prepareDirs(cfg.WorkDir, cfg.CacheDir); err != nil {
		judge.Log("FATAL", "%v", err)
		return 1
	}
	box, memory, err := configureSandbox(cfg, cgroup.DefaultInstanceName())
	if err != nil {
		judge.Log("FATAL", "sandbox self-test failed: %v", err)
		return 1
	}
	if memory != nil {
		defer cgroup.Release(memory)
	}

	// A stop cuts a held fetch short; a submission being judged is still
	// finished and reported.
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	client, err := api.New(cfg.APIURL, cfg.Token, cfg.FetchWaitSec)
	if err != nil {
		judge.Log("FATAL", "%v", err)
		return 1
	}
	judges := runner.New(cfg, box, client)
	ids := make([]string, 0, len(cfg.Languages))
	for id := range cfg.Languages {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	languages := worker.WorkingLanguages(ids, judges)
	if len(languages) == 0 {
		judge.Log("FATAL", "no language has a working toolchain")
		return 1
	}
	judge.Log("INFO", "languages: %s", strings.Join(languages, ", "))
	if info, err := os.Stat(cfg.TestlibPath); err != nil || !info.Mode().IsRegular() {
		judge.Log("WARN", "no testlib.h at %s; checkers that include it will not compile", cfg.TestlibPath)
	}
	if cfg.FetchWaitSec > 0 {
		judge.Log("INFO", "judging for %s, each fetch waiting up to %d s", cfg.APIURL, cfg.FetchWaitSec)
	} else {
		judge.Log("INFO", "judging for %s", cfg.APIURL)
	}
	if readyFile != "" {
		if err := os.WriteFile(readyFile, nil, 0o644); err != nil {
			judge.Log("WARN", "cannot write %s, so the container looks unhealthy: %v", readyFile, err)
		}
	}
	return worker.Work(ctx, client, judges, worker.Options{
		Languages:    languages,
		Variants:     runner.DescribeVariants(ctx, languages, cfg.Languages),
		PollInterval: time.Duration(cfg.PollIntervalMs) * time.Millisecond,
		RetryDelay:   retryDelay,
		Once:         parsed.once,
	}, worker.RealClock{})
}

func main() { os.Exit(run(os.Args[1:], os.Getenv)) }
