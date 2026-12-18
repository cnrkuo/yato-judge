package runner

import (
	"bytes"
	"context"
	"errors"
	"reflect"
	"strings"
	"testing"

	"github.com/cnrkuo/yato-judge/judge/internal/judge"
)

func TestDetectToolchains_ActualVersionOutput_BecomesManifestRows(t *testing.T) {
	outputs := map[string]string{
		"gcc -dumpfullversion": "16.2.0\n",
		"clang --version":      "Debian clang version 23.1.7 (https://example.invalid/llvm)\nTarget: x86_64-pc-linux-gnu\n",
		"python3 -c import platform; print(platform.python_version())": "3.14.11\n",
		"pypy3 --version": "Python 3.12.12 (abc123, Dec 01 2026, 00:00:00)\n[PyPy 8.1.1 with GCC 16.2.0]\n",
		"/usr/lib/jvm/zulu21/bin/java -version": "openjdk version \"21.0.13.1\" 2026-10-20 LTS\n" +
			"OpenJDK Runtime Environment Zulu21.54+21-CA (build 21.0.13.1+2-LTS)\n" +
			"OpenJDK 64-Bit Server VM Zulu21.54+21-CA (build 21.0.13.1+2-LTS, mixed mode, sharing)\n",
	}
	probe := func(_ context.Context, name string, args ...string) ([]byte, error) {
		command := strings.Join(append([]string{name}, args...), " ")
		output, ok := outputs[command]
		if !ok {
			return nil, errors.New("unexpected command: " + command)
		}
		return []byte(output), nil
	}

	want := []judge.Toolchain{
		{Name: "GCC", Version: "16.2.0", Standard: "C11, C++17, C++23"},
		{Name: "Clang", Version: "23.1.7", Standard: "C11, C++17, C++23"},
		{Name: "Azul Zulu", Version: "21.54+21-CA", Standard: "OpenJDK 21.0.13.1+2"},
		{Name: "CPython", Version: "3.14.11", Standard: "Python 3.14"},
		{Name: "PyPy", Version: "8.1.1", Standard: "Python 3.12"},
	}
	if got := detectToolchains(context.Background(), probe); !reflect.DeepEqual(got, want) {
		t.Errorf("toolchains = %#v, want %#v", got, want)
	}
}

func TestDetectToolchains_FailedProbe_LogsWarningAndOmitsOnlyThatRow(t *testing.T) {
	previous := judge.LogOutput
	var log bytes.Buffer
	judge.LogOutput = &log
	t.Cleanup(func() { judge.LogOutput = previous })
	probe := func(_ context.Context, name string, _ ...string) ([]byte, error) {
		if name == "gcc" {
			return []byte("16.2.0\n"), nil
		}
		return nil, errors.New("not installed")
	}

	want := []judge.Toolchain{{Name: "GCC", Version: "16.2.0", Standard: "C11, C++17, C++23"}}
	if got := detectToolchains(context.Background(), probe); !reflect.DeepEqual(got, want) {
		t.Errorf("toolchains = %#v, want %#v", got, want)
	}
	if !strings.Contains(log.String(), "[WARN]") || !strings.Contains(log.String(), "Clang") {
		t.Errorf("log = %q, want a warning naming Clang", log.String())
	}
}
