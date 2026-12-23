// Package runner judges one task: it saves the source, compiles it, runs it
// against every testcase inside the sandbox and checks the output.
//
// Task layout under work_dir:
//
//	<task>/box/      source and binary; the program's (read-only) cwd
//	<task>/io/       a copy of the input and the captured output; never
//	                 visible to the program
//	<task>/checker/  the checker's (read-only) cwd, when the problem has one
//
// A problem's own checker is compiled once and kept in the cache. It runs in
// a jail of its own after each testcase and sees only that testcase's input,
// the program's output and the expected output.
package runner

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/cnrkuo/yato-judge/judge/internal/checker"
	"github.com/cnrkuo/yato-judge/judge/internal/config"
	"github.com/cnrkuo/yato-judge/judge/internal/judge"
	"github.com/cnrkuo/yato-judge/judge/internal/sandbox"
)

// Testdata downloads testcase files; api.Client in production.
type Testdata interface {
	DownloadTestdata(ctx context.Context, submissionID, testcaseID int, kind, hash, destination string) error
}

// Runner judges tasks.
type Runner struct {
	config  config.Config
	sandbox *sandbox.Sandbox
	api     Testdata
}

// New makes a runner that runs programs in sandbox and downloads testdata from api.
func New(config config.Config, sandbox *sandbox.Sandbox, api Testdata) *Runner {
	return &Runner{config, sandbox, api}
}

var environment = []string{
	"PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
	"LANG=C.UTF-8",
	"HOME=/tmp",
	"ONLINE_JUDGE=1",
}

// failure is a submission that never reached its testcases.
type failure struct {
	verdict judge.Verdict
	message string
}

// readOutput is a captured output file; empty when the program never created it.
func readOutput(path string) string {
	file, err := os.Open(path)
	if err != nil {
		return ""
	}
	defer file.Close()
	// The API keeps 16000 bytes of a message and marks the rest as cut; more
	// than that is read so it can, and no more, whatever the program wrote.
	data, _ := io.ReadAll(io.LimitReader(file, 32*1024))
	return string(data)
}

// isContentHash says whether text is a lower-case SHA-256 in hex, and so safe as a file name.
func isContentHash(text string) bool {
	return len(text) == 64 && strings.Trim(text, "0123456789abcdef") == ""
}

// fingerprint is FNV-1a; it tells cache entries built differently apart, nothing more.
func fingerprint(hash uint64, data string) uint64 {
	for i := 0; i < len(data); i++ {
		hash ^= uint64(data[i])
		hash *= 0x100000001b3
	}
	// Keeps "ab","c" and "a","bc" apart when chained.
	return (hash ^ 0xff) * 0x100000001b3
}

func copyFile(source, target string, mode os.FileMode) error {
	in, err := os.Open(source)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(target, os.O_WRONLY|os.O_CREATE|os.O_EXCL, mode)
	if err != nil {
		return err
	}
	_, err = io.Copy(out, in)
	if closeErr := out.Close(); err == nil {
		err = closeErr
	}
	return err
}

// place makes source appear as target for a checker, whose jail runs as
// another user and cannot be given files from the judge's private
// directories directly. A hard link when both are on one filesystem (the
// usual layout), a copy otherwise.
func place(source, target string) error {
	info, err := os.Stat(source)
	if err != nil {
		return err
	}
	mode := info.Mode().Perm() | 0o044
	if err := os.Chmod(source, mode); err != nil {
		return err
	}
	if err := os.Remove(target); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	if os.Link(source, target) == nil {
		return nil
	}
	// A copy keeps the source's mode (a checker stays executable), whatever the umask.
	if err := copyFile(source, target, mode); err != nil {
		return err
	}
	return os.Chmod(target, mode)
}

// toResult judges one run; check decides the verdict of a run that ended normally.
func toResult(testcase judge.Testcase, run sandbox.Result, timeLimitMs int64, check func() checker.Outcome) judge.TestResult {
	result := judge.TestResult{TestcaseID: testcase.ID, TimeMs: min(run.CPUMs, timeLimitMs), MemoryKb: run.MemoryKb}
	switch run.Status {
	case sandbox.InternalError:
		result.Verdict, result.Message = judge.JudgeError, "Sandbox error: "+run.Error
	case sandbox.TimeLimit:
		result.Verdict, result.TimeMs = judge.TimeLimitExceeded, timeLimitMs
	case sandbox.MemoryLimit:
		result.Verdict = judge.MemoryLimitExceeded
	case sandbox.OutputLimit:
		result.Verdict = judge.OutputLimitExceeded
	case sandbox.Restricted:
		result.Verdict, result.Message = judge.RestrictedFunction, "The program used a forbidden system call"
	case sandbox.Signaled:
		result.Verdict = judge.RuntimeError
		result.Message = fmt.Sprintf("Killed by signal %d (%s)", int(run.Signal), sandbox.SignalName(run.Signal))
	case sandbox.Exited:
		if run.ExitCode != 0 {
			result.Verdict, result.Message = judge.RuntimeError, fmt.Sprintf("Exited with code %d", run.ExitCode)
		} else {
			outcome := check()
			result.Verdict, result.Score, result.Message = outcome.Verdict, outcome.Score, outcome.Message
		}
	}
	return result
}

// testdata returns the cached path of a testdata file, downloading it on a miss.
func (r *Runner) testdata(submissionID int, testcase judge.Testcase, kind, hash string) (string, error) {
	path := filepath.Join(r.config.CacheDir, hash)
	if _, err := os.Stat(path); err == nil {
		return path, nil
	}
	if err := r.api.DownloadTestdata(context.Background(), submissionID, testcase.ID, kind, hash, path); err != nil {
		return "", err
	}
	return path, nil
}

// baseSpec is a run in root's box. The jail sees only the box (as /box) and
// the system's /usr; the testdata cache, io/ (the standard streams' files)
// and the judge's config are absent.
func (r *Runner) baseSpec(root string) sandbox.RunSpec {
	limits := sandbox.DefaultLimits()
	limits.MaxProcesses = r.config.MaxProcesses
	return sandbox.RunSpec{Env: environment, Cwd: filepath.Join(root, "box"), Limits: limits}
}

// prepare creates root/box and root/io and saves the source in the box.
// header (testlib), when not empty, is copied into the box as testlib.h.
func (r *Runner) prepare(spec config.LanguageSpec, code, root, header string) error {
	box, io := filepath.Join(root, "box"), filepath.Join(root, "io")
	if err := os.RemoveAll(root); err != nil {
		return err
	}
	for _, dir := range []string{root, box, io} {
		if err := os.MkdirAll(dir, 0o700); err != nil {
			return err
		}
	}
	// The program's uid must traverse into the box but never into io/.
	for dir, mode := range map[string]os.FileMode{root: 0o711, io: 0o700, box: 0o755} {
		if err := os.Chmod(dir, mode); err != nil {
			return err
		}
	}
	if err := os.WriteFile(filepath.Join(box, spec.Source), []byte(code), 0o644); err != nil {
		return err
	}
	if header != "" {
		// Under the name checkers include, whatever the file is called here.
		if err := copyFile(header, filepath.Join(box, "testlib.h"), 0o644); err != nil {
			return err
		}
	}
	if os.Geteuid() == 0 {
		// The compiler runs as the unprivileged uid and writes into the box.
		return os.Chown(box, int(r.config.RunUID), int(r.config.RunGID))
	}
	return nil
}

// build prepares root (see prepare) and compiles the source there.
func (r *Runner) build(spec config.LanguageSpec, code, root, header string) *failure {
	if err := r.prepare(spec, code, root, header); err != nil {
		return &failure{judge.JudgeError, "Cannot prepare the work directory: " + err.Error()}
	}
	if len(spec.Compile) == 0 {
		return nil
	}
	logPath := filepath.Join(root, "io", "compile.log")
	compile := r.baseSpec(root)
	compile.Argv = spec.Compile
	compile.Stdout, compile.Stderr = logPath, logPath
	// Compilers fork and exec freely and may use every CPU.
	compile.Syscalls = sandbox.Build
	compile.AllCPUs = true
	compile.Limits.CPUMs = r.config.CompileTimeMs
	compile.Limits.WallMs = r.config.CompileTimeMs * 2
	compile.Limits.MemoryKb = r.config.CompileMemoryKb
	compile.Limits.OutputKb = 262144
	compile.Limits.MaxProcesses = max(r.config.MaxProcesses, 256)
	// g++ keeps its intermediate files in /tmp.
	compile.Limits.TmpKb = 524288

	built := r.sandbox.Run(compile)
	output := readOutput(logPath)
	switch {
	case built.Status == sandbox.InternalError:
		return &failure{judge.JudgeError, "Sandbox error: " + built.Error}
	case built.Status == sandbox.TimeLimit:
		return &failure{judge.CompileError, "Compilation timed out\n" + output}
	case built.Status == sandbox.MemoryLimit:
		return &failure{judge.CompileError, "Compilation ran out of memory\n" + output}
	case built.Status == sandbox.Exited && built.ExitCode == 0:
		return nil
	case output == "":
		return &failure{judge.CompileError, "Compilation failed"}
	default:
		return &failure{judge.CompileError, output}
	}
}

// compiledChecker returns the cached path of the compiled checker, building it on a miss.
func (r *Runner) compiledChecker(source judge.CheckerSource, interactive bool) (string, *failure) {
	command := r.config.CheckerCompile
	if interactive {
		// testlib exits with 8 at an unexpected end of file only when asked to;
		// combine needs that to tell a crash from malformed output.
		command = append(slices.Clone(command), "-DENABLE_UNEXPECTED_EOF")
	}
	// Another compiler command or testlib.h builds another binary.
	buildID := uint64(0xcbf29ce484222325)
	for _, argument := range command {
		buildID = fingerprint(buildID, argument)
	}
	header := ""
	if info, err := os.Stat(r.config.TestlibPath); err == nil && info.Mode().IsRegular() {
		testlib, _ := os.ReadFile(r.config.TestlibPath)
		buildID = fingerprint(buildID, string(testlib))
		header = r.config.TestlibPath
	}
	cached := filepath.Join(r.config.CacheDir, fmt.Sprintf("checker-%s-%016x", source.SHA256, buildID))
	if _, err := os.Stat(cached); err == nil {
		return cached, nil
	}

	// Names of our own: judges in other containers sharing the volume may
	// have our PID, and may be building this very checker.
	root, err := os.MkdirTemp(r.config.WorkDir, ".checker-*")
	if err != nil {
		return "", &failure{judge.JudgeError, "Cannot build the checker: " + err.Error()}
	}
	defer os.RemoveAll(root)
	spec := config.LanguageSpec{Source: "checker.cpp", Compile: command}
	if failed := r.build(spec, source.Source, root, header); failed != nil {
		message := "The problem's checker does not compile"
		if header == "" {
			message += " (this judge has no testlib.h at " + r.config.TestlibPath + ")"
		}
		return "", &failure{judge.JudgeError, message + ":\n" + failed.message}
	}
	// Copy-then-rename so a crash never leaves half a binary in the cache.
	staging, err := os.MkdirTemp(r.config.CacheDir, ".checker-part-*")
	if err == nil {
		defer os.RemoveAll(staging)
		partial := filepath.Join(staging, "checker")
		if err = copyFile(filepath.Join(root, "box", "checker"), partial, 0o755); err == nil {
			err = os.Rename(partial, cached)
		}
	}
	if err != nil {
		return "", &failure{judge.JudgeError, "Cannot store the compiled checker: " + err.Error()}
	}
	return cached, nil
}

// runChecker runs the checker in box, which holds its binary, on one testcase.
func (r *Runner) runChecker(box, logPath, inputPath, outputPath, expectedPath string) checker.Outcome {
	// A list, not a map keyed by source: the input and the answer may be one cached file.
	for _, file := range [][2]string{{inputPath, "input"}, {outputPath, "output"}, {expectedPath, "answer"}} {
		if err := place(file[0], filepath.Join(box, file[1])); err != nil {
			return checker.Outcome{Verdict: judge.JudgeError, Message: "Cannot hand the testcase to the checker: " + err.Error()}
		}
	}
	// A jail like a submission's, with the checker's own box in place of the program's.
	check := sandbox.RunSpec{
		Argv: []string{"./checker", "input", "output", "answer"}, Env: environment, Cwd: box, Stderr: logPath,
		ReadonlyCwd: true, Syscalls: sandbox.Build,
		Limits: sandbox.Limits{CPUMs: r.config.CheckerTimeMs, WallMs: r.config.CheckerTimeMs * 2, MemoryKb: r.config.CheckerMemoryKb,
			OutputKb: 1024, MaxProcesses: r.config.MaxProcesses, TmpKb: sandbox.DefaultLimits().TmpKb},
	}
	ran := r.sandbox.Run(check)
	fail := func(message string) checker.Outcome {
		return checker.Outcome{Verdict: judge.JudgeError, Message: message}
	}
	switch ran.Status {
	case sandbox.Exited:
		return checker.Interpret(ran.ExitCode, readOutput(logPath))
	case sandbox.InternalError:
		return fail("Sandbox error while checking: " + ran.Error)
	case sandbox.TimeLimit:
		return fail("The checker ran out of time")
	case sandbox.MemoryLimit:
		return fail("The checker ran out of memory")
	case sandbox.Signaled:
		return fail(fmt.Sprintf("The checker was killed by signal %d (%s)", int(ran.Signal), sandbox.SignalName(ran.Signal)))
	default:
		return fail("The checker did not finish")
	}
}

// Judge judges task, calling progress after each testcase with its result
// while the rest still run. Problems with the submission become verdicts;
// an error is infrastructure trouble (a malformed hash from the API,
// testdata that cannot be downloaded).
func (r *Runner) Judge(task judge.Task, progress func(judge.Testcase, judge.TestResult)) (judge.Report, error) {
	spec, ok := r.config.Languages[task.Language]
	if !ok {
		return judge.Failed(task.SubmissionID, judge.JudgeError, fmt.Sprintf("This judge does not support language %q", task.Language)), nil
	}
	// Hashes become file names; make sure they are nothing but hashes.
	for _, testcase := range task.Testcases {
		if !isContentHash(testcase.InputSHA256) || !isContentHash(testcase.OutputSHA256) {
			return judge.Report{}, errors.New("testcase has a malformed content hash")
		}
	}
	if task.Checker != nil && !isContentHash(task.Checker.SHA256) {
		return judge.Report{}, errors.New("checker has a malformed content hash")
	}

	// A directory of its own: after a claim expires, another judge sharing
	// work_dir (often with our PID) may be judging this submission too.
	root, err := os.MkdirTemp(r.config.WorkDir, fmt.Sprintf("%d-*", task.SubmissionID))
	if err != nil {
		return judge.Report{}, fmt.Errorf("cannot prepare the work directory: %w", err)
	}
	defer os.RemoveAll(root)
	failed := checkMainClass(task.Language, filepath.Join(root, "box"), r.build(spec, task.Code, root, ""))
	if failed != nil {
		return judge.Failed(task.SubmissionID, failed.verdict, failed.message), nil
	}
	io := filepath.Join(root, "io")

	// <task>/checker/ is the checker's read-only cwd: its binary and, one
	// testcase at a time, input, output and answer. <task>/interactor/ is the
	// same for an interactive problem's interactor. Like the box they must be
	// reachable by the jail's uid; submissions never see them.
	checkerBox := filepath.Join(root, "checker")
	interactorBox := filepath.Join(root, "interactor")
	if task.Interactive && task.Checker == nil {
		return judge.Failed(task.SubmissionID, judge.JudgeError, "The interactive problem has no interactor"), nil
	}
	if task.Checker != nil {
		compiled, failed := r.compiledChecker(*task.Checker, task.Interactive)
		if failed != nil {
			return judge.Failed(task.SubmissionID, failed.verdict, failed.message), nil
		}
		box, name, kind := checkerBox, "checker", "checker"
		if task.Interactive {
			box, name, kind = interactorBox, "interactor", "interactor"
		}
		err := os.Mkdir(box, 0o755)
		if err == nil {
			err = os.Chmod(box, 0o755)
		}
		if err == nil {
			err = place(compiled, filepath.Join(box, name))
		}
		if err != nil {
			return judge.Failed(task.SubmissionID, judge.JudgeError, "Cannot prepare the "+kind+" directory: "+err.Error()), nil
		}
	}

	report := judge.Report{SubmissionID: task.SubmissionID, Results: []judge.TestResult{}}
	outputPath, stdinPath := filepath.Join(io, "stdout"), filepath.Join(io, "stdin")
	comparison := checker.Lenient
	if task.StrictOutput {
		comparison = checker.Exact
	}
	for _, testcase := range task.Testcases {
		inputPath, err := r.testdata(task.SubmissionID, testcase, "input", testcase.InputSHA256)
		if err != nil {
			return judge.Report{}, err
		}
		expectedPath, err := r.testdata(task.SubmissionID, testcase, "output", testcase.OutputSHA256)
		if err != nil {
			return judge.Report{}, err
		}
		// The program reads a copy, never the cached file. Reopening
		// /proc/self/fd/0 for writing reaches whatever file its standard
		// input was opened on, mounts or not, and without root the jail's uid
		// is the judge's own, which owns the cache: the program could rewrite
		// the input the checker reads and every later run reads. A new file
		// each time, so nothing a previous run did to its copy carries over.
		// An interaction needs no copy: the interactor reads the cached input.
		if !task.Interactive {
			if err := os.Remove(stdinPath); err != nil && !errors.Is(err, os.ErrNotExist) {
				return judge.Report{}, err
			}
			if err := copyFile(inputPath, stdinPath, 0o600); err != nil {
				return judge.Report{}, fmt.Errorf("cannot copy the input: %w", err)
			}
		}
		var result judge.TestResult
		if task.Interactive {
			result = r.interact(task, spec, root, interactorBox, testcase, inputPath, expectedPath)
		} else {
			run := r.baseSpec(root)
			run.Argv, run.Env = spec.Run, programEnvironment(task.Language, task.MemoryLimitKb)
			run.Stdin, run.Stdout = stdinPath, outputPath
			run.ReadonlyCwd = true
			run.Limits.CPUMs = task.TimeLimitMs
			run.Limits.WallMs = task.TimeLimitMs*2 + 1000
			run.Limits.MemoryKb = task.MemoryLimitKb
			run.Limits.OutputKb = r.config.OutputLimitKb

			ended := programResult(task.Language, r.sandbox.Run(run), task.MemoryLimitKb)
			result = toResult(testcase, ended, task.TimeLimitMs, func() checker.Outcome {
				if task.Checker == nil {
					return checker.CompareFiles(expectedPath, outputPath, comparison)
				}
				return r.runChecker(checkerBox, filepath.Join(io, "checker.log"), inputPath, outputPath, expectedPath)
			})
		}
		report.Results = append(report.Results, result)
		if progress != nil {
			progress(testcase, result)
		}
	}
	return report, nil
}

// samples are hello-world programs by source extension, which print "ok".
var samples = map[string]string{
	".c": "#include <stdio.h>\nint main(void) { puts(\"ok\"); return 0; }\n",
	// <iostream> and <vector> catch a missing standard library (libc++).
	".cpp": "#include <iostream>\n#include <vector>\n" +
		"int main() { std::vector<const char*> v{\"ok\"}; std::cout << v[0] << '\\n'; }\n",
	".java": "public class Main { public static void main(String[] args) { System.out.println(\"ok\"); } }\n",
	".py":   "print('ok')\n",
}

func init() {
	samples[".cc"], samples[".cxx"] = samples[".cpp"], samples[".cpp"]
}

// CheckToolchain compiles and runs a hello-world program in language inside
// the sandbox, and says why the toolchain does not work, or returns nil when
// it does. Languages whose source extension it has no sample for are assumed to work.
func (r *Runner) CheckToolchain(language string) error {
	spec, ok := r.config.Languages[language]
	if !ok {
		return errors.New("not configured")
	}
	code, ok := samples[filepath.Ext(spec.Source)]
	if !ok {
		return nil
	}
	// A directory of its own: judges sharing work_dir may have our PID.
	root, err := os.MkdirTemp(r.config.WorkDir, ".check-"+language+"-*")
	if err != nil {
		return err
	}
	defer os.RemoveAll(root)
	if failed := r.build(spec, code, root, ""); failed != nil {
		return errors.New(failed.message)
	}
	outputPath := filepath.Join(root, "io", "stdout")
	run := r.baseSpec(root)
	run.Argv, run.Stdout, run.ReadonlyCwd = spec.Run, outputPath, true
	run.Env = programEnvironment(language, run.Limits.MemoryKb)
	run.Limits.CPUMs, run.Limits.WallMs = 5000, 10000
	result := r.sandbox.Run(run)
	switch {
	case result.Status == sandbox.InternalError:
		return errors.New("sandbox error: " + result.Error)
	case result.Status != sandbox.Exited || result.ExitCode != 0:
		return errors.New("the sample program did not run")
	case readOutput(outputPath) != "ok\n":
		return errors.New("the sample program printed the wrong output")
	}
	return nil
}
