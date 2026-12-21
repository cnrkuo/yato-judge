package runner

import (
	"context"
	"fmt"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/cnrkuo/yato-judge/judge/internal/config"
	"github.com/cnrkuo/yato-judge/judge/internal/judge"
)

type toolchainProbe func(ctx context.Context, name string, args ...string) ([]byte, error)

// toolchain is one family of program a variant's compile command may run.
type toolchain struct {
	name string
	// command is the program to run for the version, given the program the variant runs.
	command func(program string) string
	args    []string
	parse   func([]byte) (string, error)
}

var toolchains = map[string]toolchain{
	"gcc":     {name: "GCC", command: same, args: []string{"-dumpfullversion"}, parse: parseGCCVersion},
	"g++":     {name: "GCC", command: same, args: []string{"-dumpfullversion"}, parse: parseGCCVersion},
	"clang":   {name: "Clang", command: same, args: []string{"--version"}, parse: parseClangVersion},
	"clang++": {name: "Clang", command: same, args: []string{"--version"}, parse: parseClangVersion},
	"python3": {
		name: "CPython", command: same, parse: parseCPythonVersion,
		args: []string{"-c", "import platform; print(platform.python_version())"},
	},
	"pypy3": {name: "PyPy", command: same, args: []string{"--version"}, parse: parsePyPyVersion},
	// javac does not print the release the way java does; the java beside javac's real file is the same JDK
	// (the path may be an alternatives symlink whose sibling java points at another one).
	"javac": {
		name: "OpenJDK", args: []string{"-version"}, parse: parseOpenJDKVersion,
		command: func(program string) string {
			if resolved, err := filepath.EvalSymlinks(program); err == nil {
				program = resolved
			}
			return filepath.Join(filepath.Dir(program), "java")
		},
	},
}

func same(program string) string { return program }

// programVersionSuffix is the trailing -N or .N of a file name, so g++-13 and python3.12 are recognized.
var programVersionSuffix = regexp.MustCompile(`[-.][0-9][0-9.]*$`)

func recognize(program string) (toolchain, bool) {
	name := filepath.Base(program)
	if found, ok := toolchains[name]; ok {
		return found, true
	}
	found, ok := toolchains[programVersionSuffix.ReplaceAllString(name, "")]
	return found, ok
}

// programOf is the program a variant's build runs: the compile command's, or
// for a language without a build step the run command's, past env and NAME=value words.
func programOf(spec config.LanguageSpec) string {
	if len(spec.Compile) > 0 {
		return spec.Compile[0]
	}
	words := spec.Run
	if len(words) > 0 && (words[0] == "env" || words[0] == "/usr/bin/env") {
		words = words[1:]
	}
	for len(words) > 0 && assignment.MatchString(words[0]) {
		words = words[1:]
	}
	if len(words) == 0 {
		return ""
	}
	return words[0]
}

var assignment = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*=`)

// DescribeVariants reports, for each of languages, the toolchain and version
// behind its compile command and the command itself. A program that is not
// recognized or whose version cannot be read leaves the variant without them,
// and does not stop judging.
func DescribeVariants(ctx context.Context, languages []string, specs map[string]config.LanguageSpec) []judge.Variant {
	return describeVariants(ctx, languages, specs, func(ctx context.Context, name string, args ...string) ([]byte, error) {
		// Java writes its version to stderr, so all probes capture both streams.
		return exec.CommandContext(ctx, name, args...).CombinedOutput()
	})
}

type probed struct {
	version string
	err     error
}

func describeVariants(ctx context.Context, languages []string, specs map[string]config.LanguageSpec, probe toolchainProbe) []judge.Variant {
	results := map[string]probed{}
	variants := make([]judge.Variant, 0, len(languages))
	for _, language := range languages {
		spec := specs[language]
		variant := judge.Variant{Language: language, Compile: spec.Compile}
		program := programOf(spec)
		found, ok := recognize(program)
		if !ok {
			variants = append(variants, withinBounds(variant))
			continue
		}
		command := found.command(program)
		key := strings.Join(append([]string{command}, found.args...), " ")
		result, seen := results[key]
		if !seen {
			var output []byte
			output, result.err = probe(ctx, command, found.args...)
			if result.err == nil {
				result.version, result.err = found.parse(output)
			}
			results[key] = result
			if result.err != nil {
				judge.Log("WARN", "cannot report %s version for %s: %v", found.name, language, result.err)
			}
		}
		if result.err == nil {
			variant.Toolchain, variant.Version = found.name, result.version
		}
		variants = append(variants, withinBounds(variant))
	}
	return variants
}

// The API refuses a whole fetch whose report is out of bounds (JudgeVariantSchema),
// and a report that only feeds the About page must never stop judging.
const (
	maxToolchain = 32
	maxVersion   = 64
	maxArgs      = 64
	maxArg       = 256
)

func withinBounds(variant judge.Variant) judge.Variant {
	if len(variant.Toolchain) > maxToolchain || len(variant.Version) > maxVersion {
		judge.Log("WARN", "not reporting the %s toolchain version: longer than the API accepts", variant.Language)
		variant.Toolchain, variant.Version = "", ""
	}
	unreportable := len(variant.Compile) > maxArgs
	for _, arg := range variant.Compile {
		if arg == "" || len(arg) > maxArg {
			unreportable = true
		}
	}
	if unreportable {
		judge.Log("WARN", "not reporting the %s compile command: more than %d arguments, or an empty one, or one over %d characters", variant.Language, maxArgs, maxArg)
		variant.Compile = nil
	}
	return variant
}

func parseGCCVersion(output []byte) (string, error) {
	version := strings.TrimSpace(string(output))
	if version == "" || strings.ContainsAny(version, " \t\r\n") {
		return "", fmt.Errorf("unrecognized GCC version output")
	}
	return version, nil
}

var clangVersionPattern = regexp.MustCompile(`(?m)^.*clang version ([^\s]+)`)

func parseClangVersion(output []byte) (string, error) {
	match := clangVersionPattern.FindSubmatch(output)
	if match == nil {
		return "", fmt.Errorf("unrecognized Clang version output")
	}
	return string(match[1]), nil
}

var pythonVersionPattern = regexp.MustCompile(`^([0-9]+)\.([0-9]+)(?:\.[0-9]+)?[0-9A-Za-z.+-]*$`)

func parsePythonVersion(version string) (string, error) {
	match := pythonVersionPattern.FindStringSubmatch(version)
	if match == nil {
		return "", fmt.Errorf("unrecognized Python version %q", version)
	}
	return "Python " + match[1] + "." + match[2], nil
}

func parseCPythonVersion(output []byte) (string, error) {
	version := strings.TrimSpace(string(output))
	if _, err := parsePythonVersion(version); err != nil {
		return "", err
	}
	return version, nil
}

var (
	pypyPythonPattern  = regexp.MustCompile(`(?m)^Python ([0-9]+\.[0-9]+(?:\.[0-9]+)?[0-9A-Za-z.+-]*)`)
	pypyVersionPattern = regexp.MustCompile(`(?m)^\[PyPy ([0-9A-Za-z.+-]+)`)
)

func parsePyPyVersion(output []byte) (string, error) {
	python := pypyPythonPattern.FindSubmatch(output)
	pypy := pypyVersionPattern.FindSubmatch(output)
	if python == nil || pypy == nil {
		return "", fmt.Errorf("unrecognized PyPy version output")
	}
	standard, err := parsePythonVersion(string(python[1]))
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%s (%s)", pypy[1], standard), nil
}

var (
	openJDKVersionPattern = regexp.MustCompile(`(?m)^openjdk version "([0-9][0-9A-Za-z.+-]*)"`)
	openJDKBuildPattern   = regexp.MustCompile(`(?m)^OpenJDK Runtime Environment \(build ([0-9][0-9A-Za-z.+-]*)\)`)
)

func parseOpenJDKVersion(output []byte) (string, error) {
	release := openJDKVersionPattern.FindSubmatch(output)
	build := openJDKBuildPattern.FindSubmatch(output)
	if release == nil || build == nil {
		return "", fmt.Errorf("unrecognized OpenJDK version output")
	}
	return string(release[1]), nil
}
