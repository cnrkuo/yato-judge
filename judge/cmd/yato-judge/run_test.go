package main

// The daemon from start to exit, against a fake API and real jails.

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/cnrkuo/yato-judge/judge/internal/config"
	"github.com/cnrkuo/yato-judge/judge/internal/jailtest"
	"github.com/cnrkuo/yato-judge/judge/internal/judge"
)

// fakeAPI hands out one submission (a py3 sum with one testcase), then
// nothing, and keeps what the daemon sent.
type fakeAPI struct {
	server  *httptest.Server
	mu      sync.Mutex
	fetches [][]string
	reports []map[string]any
}

const (
	sumInput  = "20 22\n"
	sumOutput = "42\n"
)

func sha(content string) string {
	sum := sha256.Sum256([]byte(content))
	return hex.EncodeToString(sum[:])
}

func newFakeAPI(t *testing.T) *fakeAPI {
	api := &fakeAPI{}
	api.server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		api.mu.Lock()
		defer api.mu.Unlock()
		switch r.URL.Path {
		case "/judge/fetch":
			var languages []string
			for _, language := range body["languages"].([]any) {
				languages = append(languages, language.(string))
			}
			api.fetches = append(api.fetches, languages)
			if len(api.fetches) > 1 {
				fmt.Fprint(w, `{"task": null}`)
				return
			}
			fmt.Fprintf(w, `{"task": {"submissionId": 7, "problemId": 1, "language": "py3",
				"code": "print(sum(map(int, input().split())))", "timeLimitMs": 1000, "memoryLimitKb": 262144,
				"testcases": [{"id": 3, "ordinal": 0, "inputSha256": %q, "outputSha256": %q}]}}`, sha(sumInput), sha(sumOutput))
		case "/judge/testdata":
			fmt.Fprint(w, map[string]string{"input": sumInput, "output": sumOutput}[body["kind"].(string)])
		case "/judge/progress":
			fmt.Fprint(w, `{}`)
		case "/judge/report":
			api.reports = append(api.reports, body)
			fmt.Fprint(w, `{}`)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(api.server.Close)
	return api
}

// daemonConfig writes the daemon's configuration file: real jails, no
// memory cgroup (jailtest's belongs to the other tests, and the daemon
// would release it), and every default language but py3 broken, so that
// the toolchain checks are quick. change edits it before it is written.
func daemonConfig(t *testing.T, change func(map[string]any)) string {
	t.Helper()
	settings := jailtest.Settings(t)
	dir := jailtest.Dir(t)
	languages := map[string]any{}
	for id, spec := range config.DefaultLanguages() {
		if id != "py3" {
			languages[id] = map[string]any{"source": spec.Source, "compile": []string{"/bin/false"}, "run": spec.Run}
		}
	}
	file := map[string]any{
		"work_dir":       filepath.Join(dir, "work"),
		"cache_dir":      filepath.Join(dir, "cache"),
		"log_dir":        filepath.Join(dir, "logs"),
		"nsjail_path":    settings.Nsjail,
		"init_path":      settings.Init,
		"memory_cgroup":  false,
		"fetch_wait_sec": 0,
		"testlib_path":   jailtest.Testlib(),
		"languages":      languages,
	}
	if change != nil {
		change(file)
	}
	data, err := json.Marshal(file)
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, "judge.json")
	jailtest.WriteFile(t, path, string(data))
	return path
}

// environment is what run reads with getenv: the API's address and a token.
func environment(apiURL string) func(string) string {
	return func(name string) string {
		return map[string]string{"YATO_API_URL": apiURL, "YATO_JUDGE_TOKEN": "secret"}[name]
	}
}

// withReadyFile adds the file the container's health check looks for.
func withReadyFile(getenv func(string) string, path string) func(string) string {
	return func(name string) string {
		if name == "YATO_READY_FILE" {
			return path
		}
		return getenv(name)
	}
}

// logged runs fn and returns what the judge logged meanwhile.
func logged(t *testing.T, fn func()) string {
	t.Helper()
	var log bytes.Buffer
	previous := judge.LogOutput
	judge.LogOutput = &log
	defer func() { judge.LogOutput = previous }()
	fn()
	return log.String()
}

func TestRun_Once_JudgesASubmissionAndReportsItsVerdict(t *testing.T) {
	api := newFakeAPI(t)
	status := run([]string{"--config", daemonConfig(t, nil), "--once"}, environment(api.server.URL))
	if status != 0 || len(api.reports) != 1 {
		t.Fatalf("status %d, reports %v", status, api.reports)
	}
	results, _ := api.reports[0]["results"].([]any)
	if api.reports[0]["submissionId"] != 7.0 || len(results) != 1 || results[0].(map[string]any)["verdict"] != float64(judge.Accepted) {
		t.Errorf("report %v", api.reports[0])
	}
}

func TestRun_Once_AsksOnlyForLanguagesWhoseToolchainWorks(t *testing.T) {
	api := newFakeAPI(t)
	run([]string{"--config", daemonConfig(t, nil), "--once"}, environment(api.server.URL))
	if len(api.fetches) == 0 || !slices.Equal(api.fetches[0], []string{"py3"}) {
		t.Errorf("fetches %v, want [[py3]]", api.fetches)
	}
}

func TestRun_OnceWithTheAPIUnreachable_ExitsWithFailure(t *testing.T) {
	api := newFakeAPI(t)
	api.server.Close() // its address, with nothing listening
	if status := run([]string{"--config", daemonConfig(t, nil), "--once"}, environment(api.server.URL)); status != 1 {
		t.Errorf("status %d, want 1", status)
	}
}

func TestRun_WithoutAToken_ExitsWithFailureSayingSo(t *testing.T) {
	var status int
	log := logged(t, func() { status = run(nil, func(string) string { return "" }) })
	if status != 1 || !strings.Contains(log, "no judge token") {
		t.Errorf("status %d, log %q", status, log)
	}
}

func TestRun_SandboxThatCannotRun_ExitsWithFailureSayingSo(t *testing.T) {
	path := daemonConfig(t, func(file map[string]any) { file["init_path"] = "/no/such/yato-init" })
	var status int
	log := logged(t, func() { status = run([]string{"--config", path, "--once"}, environment("http://127.0.0.1:1")) })
	if status != 1 || !strings.Contains(log, "sandbox self-test failed") {
		t.Errorf("status %d, log %q", status, log)
	}
}

func TestRun_NoLanguageWithAWorkingToolchain_ExitsWithFailureSayingSo(t *testing.T) {
	path := daemonConfig(t, func(file map[string]any) {
		file["languages"].(map[string]any)["py3"] = map[string]any{"source": "main.py", "compile": []string{"/bin/false"}, "run": []string{"/usr/bin/python3", "main.py"}}
	})
	api := newFakeAPI(t)
	var status int
	log := logged(t, func() { status = run([]string{"--config", path, "--once"}, environment(api.server.URL)) })
	if status != 1 || !strings.Contains(log, "no language has a working toolchain") || len(api.fetches) != 0 {
		t.Errorf("status %d, fetches %v, log %q", status, api.fetches, log)
	}
}

func TestRun_SelfTestsPassed_WritesTheReadyFile(t *testing.T) {
	ready := filepath.Join(t.TempDir(), "ready")
	api := newFakeAPI(t)
	run([]string{"--config", daemonConfig(t, nil), "--once"}, withReadyFile(environment(api.server.URL), ready))
	if _, err := os.Stat(ready); err != nil {
		t.Errorf("the ready file: %v", err)
	}
}

// A container that restarts keeps its files: the last start's must not vouch
// for this one.
func TestRun_SelfTestsFailed_LeavesNoReadyFileFromTheLastStart(t *testing.T) {
	for name, change := range map[string]func(map[string]any){
		"sandbox": func(file map[string]any) { file["init_path"] = "/no/such/yato-init" },
		"toolchains": func(file map[string]any) {
			file["languages"].(map[string]any)["py3"] = map[string]any{"source": "main.py", "compile": []string{"/bin/false"}, "run": []string{"/usr/bin/python3", "main.py"}}
		},
	} {
		t.Run(name, func(t *testing.T) {
			ready := filepath.Join(t.TempDir(), "ready")
			if err := os.WriteFile(ready, nil, 0o644); err != nil {
				t.Fatal(err)
			}
			run([]string{"--config", daemonConfig(t, change), "--once"}, withReadyFile(environment("http://127.0.0.1:1"), ready))
			if _, err := os.Stat(ready); !os.IsNotExist(err) {
				t.Errorf("still there (%v)", err)
			}
		})
	}
}

// The file is only for the health check: a judge that works goes on without it.
func TestRun_ReadyFileCannotBeWritten_JudgesAndSaysSo(t *testing.T) {
	ready := filepath.Join(t.TempDir(), "no-such-directory", "ready")
	api := newFakeAPI(t)
	log := logged(t, func() {
		run([]string{"--config", daemonConfig(t, nil), "--once"}, withReadyFile(environment(api.server.URL), ready))
	})
	if len(api.reports) != 1 || !strings.Contains(log, "cannot write "+ready) {
		t.Errorf("reports %v, log %q", api.reports, log)
	}
}
