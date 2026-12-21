package runner

import (
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/cnrkuo/yato-judge/judge/internal/config"
	"github.com/cnrkuo/yato-judge/judge/internal/judge"
)

func fakeProbe(outputs map[string]string, calls *[]string) toolchainProbe {
	return func(_ context.Context, name string, args ...string) ([]byte, error) {
		command := strings.Join(append([]string{name}, args...), " ")
		if calls != nil {
			*calls = append(*calls, command)
		}
		output, ok := outputs[command]
		if !ok {
			return nil, errors.New("unexpected command: " + command)
		}
		return []byte(output), nil
	}
}

func TestDescribeVariants_DefaultLanguages_ReportToolchainVersionAndCompileCommand(t *testing.T) {
	probe := fakeProbe(map[string]string{
		"/usr/bin/g++ -dumpfullversion":                                         "16.2.0\n",
		"/usr/bin/clang++ --version":                                            "Debian clang version 23.1.7 (https://example.invalid/llvm)\nTarget: x86_64-pc-linux-gnu\n",
		"/usr/bin/python3 -c import platform; print(platform.python_version())": "3.14.11\n",
		"/usr/bin/pypy3 --version":                                              "Python 3.12.12 (abc123, Dec 01 2026, 00:00:00)\n[PyPy 8.1.1 with GCC 16.2.0]\n",
		"/usr/lib/jvm/java-25-openjdk-amd64/bin/java -version": "openjdk version \"25.0.2\" 2026-01-20\n" +
			"OpenJDK Runtime Environment (build 25.0.2+10-Debian-1deb14)\n" +
			"OpenJDK 64-Bit Server VM (build 25.0.2+10-Debian-1deb14, mixed mode, sharing)\n",
	}, nil)
	specs := config.DefaultLanguages()
	languages := []string{"cpp", "clang-cpp23", "py3", "pypy3", "java25"}

	want := []judge.Variant{
		{Language: "cpp", Toolchain: "GCC", Version: "16.2.0", Compile: specs["cpp"].Compile},
		{Language: "clang-cpp23", Toolchain: "Clang", Version: "23.1.7", Compile: specs["clang-cpp23"].Compile},
		{Language: "py3", Toolchain: "CPython", Version: "3.14.11", Compile: specs["py3"].Compile},
		{Language: "pypy3", Toolchain: "PyPy", Version: "8.1.1 (Python 3.12)", Compile: specs["pypy3"].Compile},
		{Language: "java25", Toolchain: "OpenJDK", Version: "25.0.2", Compile: specs["java25"].Compile},
	}
	if got := describeVariants(context.Background(), languages, specs, probe); !reflect.DeepEqual(got, want) {
		t.Errorf("variants = %#v, want %#v", got, want)
	}
}

func TestDescribeVariants_VersionedCompilerName_IsStillRecognized(t *testing.T) {
	compile := []string{"/usr/bin/g++-13", "-O2", "-o", "main", "main.cpp"}
	specs := map[string]config.LanguageSpec{"cpp": {Compile: compile}}
	probe := fakeProbe(map[string]string{"/usr/bin/g++-13 -dumpfullversion": "13.3.0\n"}, nil)

	want := []judge.Variant{{Language: "cpp", Toolchain: "GCC", Version: "13.3.0", Compile: compile}}
	if got := describeVariants(context.Background(), []string{"cpp"}, specs, probe); !reflect.DeepEqual(got, want) {
		t.Errorf("variants = %#v, want %#v", got, want)
	}
}

func TestDescribeVariants_UnrecognizedProgram_ReportsTheCompileCommandWithoutAVersion(t *testing.T) {
	compile := []string{"/opt/wrap/build.sh", "main.c"}
	specs := map[string]config.LanguageSpec{"c": {Compile: compile}}
	var calls []string

	want := []judge.Variant{{Language: "c", Compile: compile}}
	if got := describeVariants(context.Background(), []string{"c"}, specs, fakeProbe(nil, &calls)); !reflect.DeepEqual(got, want) {
		t.Errorf("variants = %#v, want %#v", got, want)
	}
	if len(calls) != 0 {
		t.Errorf("probed %v, want nothing", calls)
	}
}

func TestDescribeVariants_FailingProbe_StillReportsTheVariant(t *testing.T) {
	previous := judge.LogOutput
	var log bytes.Buffer
	judge.LogOutput = &log
	t.Cleanup(func() { judge.LogOutput = previous })
	specs := config.DefaultLanguages()

	want := []judge.Variant{{Language: "cpp", Compile: specs["cpp"].Compile}}
	if got := describeVariants(context.Background(), []string{"cpp"}, specs, fakeProbe(nil, nil)); !reflect.DeepEqual(got, want) {
		t.Errorf("variants = %#v, want %#v", got, want)
	}
	if !strings.Contains(log.String(), "[WARN]") || !strings.Contains(log.String(), "GCC") {
		t.Errorf("log = %q, want a warning naming GCC", log.String())
	}
}

func TestDescribeVariants_NoCompileStep_ProbesTheRunCommandPastEnv(t *testing.T) {
	specs := map[string]config.LanguageSpec{
		"pypy3": {Run: []string{"/usr/bin/env", "PYPY_GC_NURSERY=4M", "/usr/bin/pypy3", "main.py"}},
	}
	probe := fakeProbe(map[string]string{
		"/usr/bin/pypy3 --version": "Python 3.12.12 (abc123, Dec 01 2026, 00:00:00)\n[PyPy 8.1.1 with GCC 16.2.0]\n",
	}, nil)

	want := []judge.Variant{{Language: "pypy3", Toolchain: "PyPy", Version: "8.1.1 (Python 3.12)"}}
	if got := describeVariants(context.Background(), []string{"pypy3"}, specs, probe); !reflect.DeepEqual(got, want) {
		t.Errorf("variants = %#v, want %#v", got, want)
	}
}

func TestDescribeVariants_SharedProgram_IsProbedOnce(t *testing.T) {
	specs := config.DefaultLanguages()
	var calls []string
	probe := fakeProbe(map[string]string{"/usr/bin/g++ -dumpfullversion": "16.2.0\n"}, &calls)

	describeVariants(context.Background(), []string{"cpp", "cpp23"}, specs, probe)
	if len(calls) != 1 {
		t.Errorf("probed %v, want one probe", calls)
	}
}

func TestDescribeVariants_CompileBeyondTheAPIBounds_IsLeftOut(t *testing.T) {
	many := make([]string, 65)
	for i := range many {
		many[i] = "/usr/bin/g++"
	}
	cases := map[string][]string{
		"EmptyArgument": {"/usr/bin/g++", ""},
		"LongArgument":  {"/usr/bin/g++", strings.Repeat("a", 257)},
		"TooManyArgs":   many,
	}
	for name, compile := range cases {
		t.Run(name, func(t *testing.T) {
			previous := judge.LogOutput
			var log bytes.Buffer
			judge.LogOutput = &log
			t.Cleanup(func() { judge.LogOutput = previous })
			specs := map[string]config.LanguageSpec{"cpp": {Compile: compile}}
			probe := fakeProbe(map[string]string{"/usr/bin/g++ -dumpfullversion": "13.3.0\n"}, nil)

			want := []judge.Variant{{Language: "cpp", Toolchain: "GCC", Version: "13.3.0"}}
			if got := describeVariants(context.Background(), []string{"cpp"}, specs, probe); !reflect.DeepEqual(got, want) {
				t.Errorf("variants = %#v, want %#v", got, want)
			}
			if !strings.Contains(log.String(), "[WARN]") || !strings.Contains(log.String(), "cpp") {
				t.Errorf("log = %q, want a warning naming cpp", log.String())
			}
		})
	}
}

func TestDescribeVariants_UnrecognizedProgramBeyondTheAPIBounds_IsLeftOut(t *testing.T) {
	previous := judge.LogOutput
	judge.LogOutput = &bytes.Buffer{}
	t.Cleanup(func() { judge.LogOutput = previous })
	specs := map[string]config.LanguageSpec{"c": {Compile: []string{"/opt/wrap/build.sh", ""}}}

	want := []judge.Variant{{Language: "c"}}
	if got := describeVariants(context.Background(), []string{"c"}, specs, fakeProbe(nil, nil)); !reflect.DeepEqual(got, want) {
		t.Errorf("variants = %#v, want %#v", got, want)
	}
}

func TestDescribeVariants_VersionBeyondTheAPIBounds_IsLeftOut(t *testing.T) {
	previous := judge.LogOutput
	var log bytes.Buffer
	judge.LogOutput = &log
	t.Cleanup(func() { judge.LogOutput = previous })
	compile := []string{"/usr/bin/g++", "main.cpp"}
	specs := map[string]config.LanguageSpec{"cpp": {Compile: compile}}
	probe := fakeProbe(map[string]string{"/usr/bin/g++ -dumpfullversion": strings.Repeat("1", 65) + "\n"}, nil)

	want := []judge.Variant{{Language: "cpp", Compile: compile}}
	if got := describeVariants(context.Background(), []string{"cpp"}, specs, probe); !reflect.DeepEqual(got, want) {
		t.Errorf("variants = %#v, want %#v", got, want)
	}
	if !strings.Contains(log.String(), "[WARN]") || !strings.Contains(log.String(), "cpp") {
		t.Errorf("log = %q, want a warning naming cpp", log.String())
	}
}

func TestDescribeVariants_SymlinkedJavac_ProbesTheJavaBesideItsTarget(t *testing.T) {
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	jdk, links := filepath.Join(root, "jdk", "bin"), filepath.Join(root, "alternatives")
	for _, dir := range []string{jdk, links} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(jdk, "javac"), nil, 0o755); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(links, "javac")
	if err := os.Symlink(filepath.Join(jdk, "javac"), link); err != nil {
		t.Fatal(err)
	}
	specs := map[string]config.LanguageSpec{"java25": {Compile: []string{link, "Main.java"}}}
	var calls []string
	probe := fakeProbe(map[string]string{
		filepath.Join(jdk, "java") + " -version": "openjdk version \"25.0.2\" 2026-01-20\n",
	}, &calls)

	describeVariants(context.Background(), []string{"java25"}, specs, probe)
	if want := []string{filepath.Join(jdk, "java") + " -version"}; !reflect.DeepEqual(calls, want) {
		t.Errorf("probed %v, want %v", calls, want)
	}
}
