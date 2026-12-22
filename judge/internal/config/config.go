// Package config loads the judge's configuration: built-in defaults, then a
// JSON file (comments allowed), then a few environment variables.
package config

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// LanguageSpec says how to build and run submissions in one language.
type LanguageSpec struct {
	// Source is the file name the submitted code is saved as.
	Source string `json:"source"`
	// Compile is empty when the language needs no build step.
	Compile []string `json:"compile"`
	Run     []string `json:"run"`
}

// Config is the judge's configuration.
type Config struct {
	APIURL string `json:"api_url"`
	Token  string `json:"token"`
	// WorkDir is scratch space: one sub-directory per task, removed afterwards.
	WorkDir string `json:"work_dir"`
	// CacheDir is the content-addressed testdata cache.
	CacheDir string `json:"cache_dir"`
	// LogDir holds the log file, besides stderr; empty writes none.
	LogDir string `json:"log_dir"`
	// FetchWaitSec is how long the API may hold a fetch open while no
	// submission is waiting (long polling); 0 asks without waiting.
	FetchWaitSec int `json:"fetch_wait_sec"`
	// PollIntervalMs is the least time between two fetches that found nothing.
	PollIntervalMs int `json:"poll_interval_ms"`
	// RunUID and RunGID are who submissions run as when the judge runs as root.
	RunUID uint32 `json:"run_uid"`
	RunGID uint32 `json:"run_gid"`
	// NsjailPath is the nsjail binary; a bare name is looked up in PATH.
	NsjailPath string `json:"nsjail_path"`
	// InitPath is the program that runs as PID 1 inside every jail.
	InitPath string `json:"init_path"`
	// MemoryCgroup enforces memory limits with a cgroup when the system allows it.
	MemoryCgroup bool `json:"memory_cgroup"`
	// CgroupRoot is the cgroup v2 filesystem, or the judge's delegated subtree.
	CgroupRoot      string `json:"cgroup_root"`
	OutputLimitKb   int64  `json:"output_limit_kb"`
	CompileTimeMs   int64  `json:"compile_time_ms"`
	CompileMemoryKb int64  `json:"compile_memory_kb"`
	MaxProcesses    int    `json:"max_processes"`
	// CheckerCompile builds a problem's checker from checker.cpp into checker,
	// with a copy of testlib.h next to the source.
	// Keep it free of -march=native: judges with different CPUs may share the
	// cache, and its key does not name the CPU.
	CheckerCompile []string `json:"checker_compile"`
	// TestlibPath is testlib.h for checkers; without it only checkers that do not include it build.
	TestlibPath     string `json:"testlib_path"`
	CheckerTimeMs   int64  `json:"checker_time_ms"`
	CheckerMemoryKb int64  `json:"checker_memory_kb"`
	// Languages is keyed by the language ids of the API contract.
	Languages map[string]LanguageSpec `json:"languages"`
}

// DefaultLanguages are the languages available out of the box; a config file may override or extend them.
func DefaultLanguages() map[string]LanguageSpec {
	return map[string]LanguageSpec{
		"c": {"main.c", []string{"/usr/bin/gcc", "-std=c11", "-O2", "-o", "main", "main.c", "-lm"}, []string{"./main"}},
		// A submission runs on the judge that compiled it, so C++ may use all of
		// its CPU, except to fuse a*b + c into one rounding: b*b - a*c could then
		// come out just below zero instead of zero, on some judges only.
		"cpp":     {"main.cpp", []string{"/usr/bin/g++", "-std=gnu++17", "-O2", "-march=native", "-ffp-contract=off", "-o", "main", "main.cpp"}, []string{"./main"}},
		"cpp23":   {"main.cpp", []string{"/usr/bin/g++", "-std=gnu++23", "-O2", "-march=native", "-ffp-contract=off", "-o", "main", "main.cpp"}, []string{"./main"}},
		"clang-c": {"main.c", []string{"/usr/bin/clang", "-std=c11", "-O2", "-o", "main", "main.c", "-lm"}, []string{"./main"}},
		// Clang with LLVM's libc++ instead of libstdc++ (apt: clang libc++-dev libc++abi-dev).
		"clang-cpp17": {"main.cpp", []string{"/usr/bin/clang++", "-std=c++17", "-stdlib=libc++", "-O2", "-march=native", "-ffp-contract=off", "-o", "main", "main.cpp"}, []string{"./main"}},
		"clang-cpp23": {"main.cpp", []string{"/usr/bin/clang++", "-std=c++23", "-stdlib=libc++", "-O2", "-march=native", "-ffp-contract=off", "-o", "main", "main.cpp"}, []string{"./main"}},
		// Byte-compiling surfaces syntax errors as a compile error.
		"py3": {"main.py", []string{"/usr/bin/python3", "-m", "py_compile", "main.py"}, []string{"/usr/bin/python3", "main.py"}},
		// PyPy sizes its nursery from the CPU's cache, so a solution could pass on
		// one judge and exceed its memory limit on another; 4 MB everywhere.
		"pypy3": {"main.py", []string{"/usr/bin/pypy3", "-m", "py_compile", "main.py"}, []string{"/usr/bin/env", "PYPY_GC_NURSERY=4M", "/usr/bin/pypy3", "main.py"}},
		// OpenJDK 21 and 25 (apt: openjdk-21-jdk-headless openjdk-25-jdk-headless).
		// The runner adds the heap limit, which follows the problem's memory
		// limit (runner/java.go). Left alone, the JVM sizes its first heap from
		// the machine's memory: 16 MB everywhere. An array must fit in one
		// generation of the heap, and by default the larger has only two thirds
		// of it: with NewRatio=8 it has eight ninths. 64 MB of stack allows
		// recursion hundreds of thousands of calls deep. The jail has no
		// /dev/random, without which SecureRandom and UUID hang.
		"java": {"Main.java",
			[]string{"/usr/lib/jvm/java-21-openjdk-amd64/bin/javac", "-J-XX:+UseSerialGC", "-J-Xmx1g", "-J-XX:TieredStopAtLevel=1", "-proc:none", "-encoding", "UTF-8", "-d", ".", "Main.java"},
			[]string{"/usr/lib/jvm/java-21-openjdk-amd64/bin/java", "-XX:+UseSerialGC", "-XX:NewRatio=8", "-XX:-UsePerfData", "-Xms16m", "-Xss64m", "-Djava.security.egd=file:/dev/urandom", "Main"}},
		"java25": {"Main.java",
			[]string{"/usr/lib/jvm/java-25-openjdk-amd64/bin/javac", "-J-XX:+UseSerialGC", "-J-Xmx1g", "-J-XX:TieredStopAtLevel=1", "-proc:none", "-encoding", "UTF-8", "-d", ".", "Main.java"},
			[]string{"/usr/lib/jvm/java-25-openjdk-amd64/bin/java", "-XX:+UseSerialGC", "-XX:NewRatio=8", "-XX:-UsePerfData", "-Xms16m", "-Xss64m", "-Djava.security.egd=file:/dev/urandom", "Main"}},
	}
}

func defaults() Config {
	return Config{
		APIURL:          "http://127.0.0.1:3001",
		WorkDir:         "/var/lib/yato-judge/work",
		CacheDir:        "/var/lib/yato-judge/cache",
		LogDir:          "/var/lib/yato-judge/logs",
		FetchWaitSec:    25,
		PollIntervalMs:  1000,
		RunUID:          65534,
		RunGID:          65534,
		NsjailPath:      "nsjail",
		InitPath:        "/usr/local/libexec/yato-judge/yato-init",
		MemoryCgroup:    true,
		CgroupRoot:      "/sys/fs/cgroup",
		OutputLimitKb:   65536,
		CompileTimeMs:   15000,
		CompileMemoryKb: 2097152,
		MaxProcesses:    64,
		CheckerCompile:  []string{"/usr/bin/g++", "-std=c++20", "-O2", "-o", "checker", "checker.cpp"},
		TestlibPath:     "/usr/local/share/yato-judge/testlib.h",
		CheckerTimeMs:   10000,
		CheckerMemoryKb: 1048576,
		Languages:       DefaultLanguages(),
	}
}

// Load reads the configuration: the defaults, then the JSON file at path
// (none when empty), then YATO_API_URL, YATO_JUDGE_TOKEN and YATO_CGROUP_ROOT
// from getenv when they are set and not empty.
func Load(path string, getenv func(string) string) (Config, error) {
	config := defaults()
	if path != "" {
		data, err := os.ReadFile(path)
		if err != nil {
			return Config{}, fmt.Errorf("cannot open config file %s: %w", path, err)
		}
		if err := decode(data, &config); err != nil {
			return Config{}, fmt.Errorf("invalid config file %s: %w", path, err)
		}
	}
	for name, target := range map[string]*string{
		"YATO_API_URL":     &config.APIURL,
		"YATO_JUDGE_TOKEN": &config.Token,
		"YATO_CGROUP_ROOT": &config.CgroupRoot,
	} {
		if value := getenv(name); value != "" {
			*target = value
		}
	}

	if config.Token == "" {
		return Config{}, errors.New(`no judge token configured ("token" or YATO_JUDGE_TOKEN)`)
	}
	if config.FetchWaitSec < 0 {
		return Config{}, errors.New("fetch_wait_sec must be 0 or more")
	}
	ids := make([]string, 0, len(config.Languages))
	for id := range config.Languages {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	for _, id := range ids {
		if spec := config.Languages[id]; spec.Source == "" || len(spec.Run) == 0 {
			return Config{}, fmt.Errorf("invalid config file %s: language %q needs a source and a run command", path, id)
		}
	}
	config.APIURL = strings.TrimRight(config.APIURL, "/")
	var err error
	if config.WorkDir, err = filepath.Abs(config.WorkDir); err != nil {
		return Config{}, err
	}
	if config.CacheDir, err = filepath.Abs(config.CacheDir); err != nil {
		return Config{}, err
	}
	// Not Abs of "": that is the current directory.
	if config.LogDir != "" {
		if config.LogDir, err = filepath.Abs(config.LogDir); err != nil {
			return Config{}, err
		}
	}
	return config, nil
}

// decode reads JSON with comments into config, over the values already there.
// A language in the file replaces the built-in one of the same id whole.
func decode(data []byte, config *Config) error {
	plain, err := stripComments(data)
	if err != nil {
		return err
	}
	decoder := json.NewDecoder(bytes.NewReader(plain))
	if err := decoder.Decode(config); err != nil {
		return err
	}
	// Only the end may follow: More() alone misses a stray "}" or "]".
	if _, err := decoder.Token(); err != io.EOF {
		return errors.New("unexpected data after the configuration")
	}
	return nil
}

// stripComments blanks out // and /* */ comments outside strings, keeping
// line breaks so that error offsets still point at the right line.
func stripComments(data []byte) ([]byte, error) {
	out := bytes.Clone(data)
	inString := false
	for i := 0; i < len(out); i++ {
		switch {
		case inString:
			if out[i] == '\\' {
				i++
			} else if out[i] == '"' {
				inString = false
			}
		case out[i] == '"':
			inString = true
		case out[i] == '/' && i+1 < len(out) && out[i+1] == '/':
			for ; i < len(out) && out[i] != '\n'; i++ {
				out[i] = ' '
			}
		case out[i] == '/' && i+1 < len(out) && out[i+1] == '*':
			end := bytes.Index(out[i+2:], []byte("*/"))
			if end < 0 {
				return nil, errors.New("unterminated /* comment")
			}
			for j := i; j < i+2+end+2; j++ {
				if out[j] != '\n' {
					out[j] = ' '
				}
			}
			i += 2 + end + 1
		}
	}
	return out, nil
}
