package runner

import (
	"context"
	"fmt"
	"os/exec"
	"regexp"
	"strings"

	"github.com/cnrkuo/yato-judge/judge/internal/judge"
)

const compilerStandards = "C11, C++17, C++23"

type toolchainProbe func(ctx context.Context, name string, args ...string) ([]byte, error)

type toolchainSpec struct {
	name    string
	command string
	args    []string
	parse   func([]byte) (judge.Toolchain, error)
}

// DetectToolchains reports the versions of the default language toolchains.
// A missing or broken tool is omitted and logged; it does not stop judging.
func DetectToolchains(ctx context.Context) []judge.Toolchain {
	return detectToolchains(ctx, func(ctx context.Context, name string, args ...string) ([]byte, error) {
		// Java writes its version to stderr, so all probes capture both streams.
		return exec.CommandContext(ctx, name, args...).CombinedOutput()
	})
}

func detectToolchains(ctx context.Context, probe toolchainProbe) []judge.Toolchain {
	specs := []toolchainSpec{
		{name: "GCC", command: "gcc", args: []string{"-dumpfullversion"}, parse: parseGCCVersion},
		{name: "Clang", command: "clang", args: []string{"--version"}, parse: parseClangVersion},
		{name: "Azul Zulu", command: "/usr/lib/jvm/zulu21/bin/java", args: []string{"-version"}, parse: parseZuluVersion},
		{name: "CPython", command: "python3", args: []string{"-c", "import platform; print(platform.python_version())"}, parse: parseCPythonVersion},
		{name: "PyPy", command: "pypy3", args: []string{"--version"}, parse: parsePyPyVersion},
	}
	toolchains := make([]judge.Toolchain, 0, len(specs))
	for _, spec := range specs {
		output, err := probe(ctx, spec.command, spec.args...)
		if err == nil {
			var toolchain judge.Toolchain
			toolchain, err = spec.parse(output)
			if err == nil {
				toolchains = append(toolchains, toolchain)
				continue
			}
		}
		judge.Log("WARN", "cannot report %s version: %v", spec.name, err)
	}
	return toolchains
}

func parseGCCVersion(output []byte) (judge.Toolchain, error) {
	version := strings.TrimSpace(string(output))
	if version == "" || strings.ContainsAny(version, " \t\r\n") {
		return judge.Toolchain{}, fmt.Errorf("unrecognized GCC version output")
	}
	return judge.Toolchain{Name: "GCC", Version: version, Standard: compilerStandards}, nil
}

var clangVersionPattern = regexp.MustCompile(`(?m)^.*clang version ([^\s]+)`)

func parseClangVersion(output []byte) (judge.Toolchain, error) {
	match := clangVersionPattern.FindSubmatch(output)
	if match == nil {
		return judge.Toolchain{}, fmt.Errorf("unrecognized Clang version output")
	}
	return judge.Toolchain{Name: "Clang", Version: string(match[1]), Standard: compilerStandards}, nil
}

var pythonVersionPattern = regexp.MustCompile(`^([0-9]+)\.([0-9]+)(?:\.[0-9]+)?[0-9A-Za-z.+-]*$`)

func parsePythonVersion(version string) (string, error) {
	match := pythonVersionPattern.FindStringSubmatch(version)
	if match == nil {
		return "", fmt.Errorf("unrecognized Python version %q", version)
	}
	return "Python " + match[1] + "." + match[2], nil
}

func parseCPythonVersion(output []byte) (judge.Toolchain, error) {
	version := strings.TrimSpace(string(output))
	standard, err := parsePythonVersion(version)
	if err != nil {
		return judge.Toolchain{}, err
	}
	return judge.Toolchain{Name: "CPython", Version: version, Standard: standard}, nil
}

var (
	pypyPythonPattern  = regexp.MustCompile(`(?m)^Python ([0-9]+\.[0-9]+(?:\.[0-9]+)?[0-9A-Za-z.+-]*)`)
	pypyVersionPattern = regexp.MustCompile(`(?m)^\[PyPy ([0-9A-Za-z.+-]+)`)
)

func parsePyPyVersion(output []byte) (judge.Toolchain, error) {
	python := pypyPythonPattern.FindSubmatch(output)
	pypy := pypyVersionPattern.FindSubmatch(output)
	if python == nil || pypy == nil {
		return judge.Toolchain{}, fmt.Errorf("unrecognized PyPy version output")
	}
	standard, err := parsePythonVersion(string(python[1]))
	if err != nil {
		return judge.Toolchain{}, err
	}
	return judge.Toolchain{Name: "PyPy", Version: string(pypy[1]), Standard: standard}, nil
}

var (
	zuluImplementorPattern = regexp.MustCompile(`Zulu([0-9]+\.[0-9]+[0-9A-Za-z.+-]*)`)
	openJDKBuildPattern    = regexp.MustCompile(`\(build ([0-9][0-9A-Za-z.+-]*)`)
)

func parseZuluVersion(output []byte) (judge.Toolchain, error) {
	implementor := zuluImplementorPattern.FindSubmatch(output)
	build := openJDKBuildPattern.FindSubmatch(output)
	if implementor == nil || build == nil {
		return judge.Toolchain{}, fmt.Errorf("unrecognized Azul Zulu version output")
	}
	openJDKBuild := strings.TrimSuffix(string(build[1]), "-LTS")
	return judge.Toolchain{
		Name: "Azul Zulu", Version: string(implementor[1]), Standard: "OpenJDK " + openJDKBuild,
	}, nil
}
