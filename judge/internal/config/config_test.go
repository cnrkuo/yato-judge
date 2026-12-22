package config

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// env is an environment with only these variables set.
func env(vars map[string]string) func(string) string {
	return func(name string) string { return vars[name] }
}

var noEnv = env(nil)

// file writes a config file for one test and returns its path.
func file(t *testing.T, content string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "config.json")
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	return path
}

func load(t *testing.T, path string, getenv func(string) string) Config {
	t.Helper()
	config, err := Load(path, getenv)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	return config
}

func TestLoad_File_OverridesOnlyTheKeysItSets(t *testing.T) {
	config := load(t, file(t, `{"token": "t", "max_processes": 8}`), noEnv)
	defaults := load(t, "", env(map[string]string{"YATO_JUDGE_TOKEN": "t"}))
	if config.MaxProcesses != 8 || config.CompileTimeMs != defaults.CompileTimeMs {
		t.Errorf("max_processes = %d, compile_time_ms = %d; want 8 and the default %d",
			config.MaxProcesses, config.CompileTimeMs, defaults.CompileTimeMs)
	}
}

func TestLoad_FileWithComments_IsRead(t *testing.T) {
	config := load(t, file(t, `{
		// A line comment, like in config.example.json.
		"token": "t", /* a block comment */
		"api_url": "http://a/b//c" // slashes inside a string are not a comment
	}`), noEnv)
	if config.APIURL != "http://a/b//c" {
		t.Errorf("api_url = %q", config.APIURL)
	}
}

func TestLoad_CommentMarkersInsideAString_StayInTheString(t *testing.T) {
	config := load(t, file(t, `{"token": "a \"/* b */\" // c"}`), noEnv)
	if config.Token != `a "/* b */" // c` {
		t.Errorf("token = %q", config.Token)
	}
}

func TestLoad_APIURLWithTrailingSlashes_LosesThem(t *testing.T) {
	config := load(t, file(t, `{"token": "t", "api_url": "https://oj.example.com/api//"}`), noEnv)
	if config.APIURL != "https://oj.example.com/api" {
		t.Errorf("api_url = %q", config.APIURL)
	}
}

func TestLoad_Environment_OverridesTheFile(t *testing.T) {
	config := load(t, file(t, `{"token": "file", "api_url": "http://file", "cgroup_root": "/file"}`),
		env(map[string]string{"YATO_API_URL": "http://env", "YATO_JUDGE_TOKEN": "env", "YATO_CGROUP_ROOT": "/env"}))
	got := []string{config.APIURL, config.Token, config.CgroupRoot}
	if strings.Join(got, " ") != "http://env env /env" {
		t.Errorf("api_url, token, cgroup_root = %q", got)
	}
}

func TestLoad_EmptyEnvironmentVariable_IsIgnored(t *testing.T) {
	config := load(t, file(t, `{"token": "t", "cgroup_root": "/file"}`), env(map[string]string{"YATO_CGROUP_ROOT": ""}))
	if config.CgroupRoot != "/file" {
		t.Errorf("cgroup_root = %q, want /file", config.CgroupRoot)
	}
}

func TestLoad_WithoutAFile_UsesTheDefaultLanguages(t *testing.T) {
	config := load(t, "", env(map[string]string{"YATO_JUDGE_TOKEN": "t"}))
	if len(config.Languages) != 10 {
		t.Errorf("%d languages, want the 10 built-in ones", len(config.Languages))
	}
}

func TestDefaultLanguages_Cpp_IsCompiledForTheJudgesOwnCPU(t *testing.T) {
	languages := DefaultLanguages()
	for _, id := range []string{"cpp", "cpp23", "clang-cpp17", "clang-cpp23"} {
		if compile := languages[id].Compile; !slices.Contains(compile, "-march=native") {
			t.Errorf("%s compiles with %q, want -march=native", id, compile)
		}
	}
}

func TestDefaultLanguages_Cpp_DoesNotFuseMultiplyAndAdd(t *testing.T) {
	languages := DefaultLanguages()
	for _, id := range []string{"cpp", "cpp23", "clang-cpp17", "clang-cpp23"} {
		if compile := languages[id].Compile; !slices.Contains(compile, "-ffp-contract=off") {
			t.Errorf("%s compiles with %q, want -ffp-contract=off", id, compile)
		}
	}
}

func TestLoad_FileLanguages_ReplaceOrAddWithoutDroppingTheRest(t *testing.T) {
	config := load(t, file(t, `{"token": "t", "languages": {
		"cpp": {"source": "main.cpp", "compile": ["/usr/bin/g++", "-std=c++20"], "run": ["./main"]},
		"lua": {"source": "main.lua", "run": ["/usr/bin/lua", "main.lua"]}
	}}`), noEnv)
	cpp, lua, py3 := config.Languages["cpp"], config.Languages["lua"], config.Languages["py3"]
	if len(cpp.Compile) != 2 || lua.Compile != nil || py3.Source == "" {
		t.Errorf("cpp = %+v, lua = %+v, py3 = %+v", cpp, lua, py3)
	}
}

func TestLoad_WorkAndCacheDirectories_AreMadeAbsolute(t *testing.T) {
	config := load(t, file(t, `{"token": "t", "work_dir": "work", "cache_dir": "cache"}`), noEnv)
	if !filepath.IsAbs(config.WorkDir) || !filepath.IsAbs(config.CacheDir) {
		t.Errorf("work_dir = %q, cache_dir = %q", config.WorkDir, config.CacheDir)
	}
}

func TestLoad_BrokenConfiguration_IsRefusedWithAReason(t *testing.T) {
	cases := []struct{ name, path, reason string }{
		{"missing file", "/no/such/config.json", "cannot open"},
		{"bad syntax", file(t, "{ nope"), "invalid config"},
		{"wrong type", file(t, `{"token": "t", "max_processes": "many"}`), "invalid config"},
		{"unterminated comment", file(t, `{"token": "t"} /* open`), "invalid config"},
		{"stray closing brace", file(t, `{"token": "t"} }`), "invalid config"},
		{"second value", file(t, `{"token": "t"} {}`), "invalid config"},
		{"language without run", file(t, `{"token": "t", "languages": {"lua": {"source": "main.lua"}}}`), "lua"},
		{"no token", file(t, `{}`), "no judge token"},
		{"negative wait", file(t, `{"token": "t", "fetch_wait_sec": -1}`), "fetch_wait_sec"},
	}
	for _, c := range cases {
		_, err := Load(c.path, noEnv)
		if err == nil || !strings.Contains(err.Error(), c.reason) {
			t.Errorf("%s: error = %v, want one mentioning %q", c.name, err, c.reason)
		}
	}
}

func TestLoad_TheExampleFile_IsValid(t *testing.T) {
	load(t, filepath.Join("..", "..", "config.example.json"), noEnv)
}

func TestLoad_EmptyLogDir_StaysEmpty(t *testing.T) {
	config := load(t, file(t, `{"token": "t", "log_dir": ""}`), noEnv)
	if config.LogDir != "" {
		t.Errorf("log_dir = %q, want none", config.LogDir)
	}
}

func TestLoad_RelativeLogDir_IsMadeAbsolute(t *testing.T) {
	config := load(t, file(t, `{"token": "t", "log_dir": "logs"}`), noEnv)
	if !filepath.IsAbs(config.LogDir) || filepath.Base(config.LogDir) != "logs" {
		t.Errorf("log_dir = %q", config.LogDir)
	}
}
