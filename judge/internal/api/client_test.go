package api

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/cnrkuo/yato-judge/judge/internal/judge"
)

// fakeAPI answers every request with handle and records the last one.
type fakeAPI struct {
	server *httptest.Server
	path   string
	auth   string
	body   map[string]any
}

func newFakeAPI(t *testing.T, handle func(w http.ResponseWriter, r *http.Request)) *fakeAPI {
	t.Helper()
	api := &fakeAPI{}
	api.server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		api.path, api.auth = r.URL.Path, r.Header.Get("Authorization")
		data, _ := io.ReadAll(r.Body)
		api.body = nil
		_ = json.Unmarshal(data, &api.body)
		handle(w, r)
	}))
	t.Cleanup(api.server.Close)
	return api
}

func reply(body string) func(http.ResponseWriter, *http.Request) {
	return func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, body)
	}
}

func client(t *testing.T, url string, waitSec int) *Client {
	t.Helper()
	c, err := New(url, "secret", waitSec)
	if err != nil {
		t.Fatal(err)
	}
	return c
}

const noTask = `{"task":null}`

// sha is content's SHA-256 in hex, as the API names testdata.
func sha(content string) string {
	sum := sha256.Sum256([]byte(content))
	return hex.EncodeToString(sum[:])
}

const taskFields = `"submissionId":41,"problemId":2,"language":"cpp","code":"int main(){}","timeLimitMs":1000,` +
	`"memoryLimitKb":65536,"testcases":[{"id":7,"ordinal":0,"inputSha256":"in","outputSha256":"out"}]`

func TestNew_URLWithoutHTTPScheme_IsRefused(t *testing.T) {
	if _, err := New("api:3001", "secret", 0); err == nil {
		t.Error("New accepted an address without http:// or https://")
	}
}

func TestClient_EveryCall_CarriesTheTokenUnderTheBasePath(t *testing.T) {
	api := newFakeAPI(t, reply(noTask))
	if _, err := client(t, api.server.URL+"/api/", 0).Fetch(context.Background(), nil, nil, nil); err != nil {
		t.Fatal(err)
	}
	if api.path != "/api/judge/fetch" || api.auth != "Bearer secret" {
		t.Errorf("path = %q, authorization = %q", api.path, api.auth)
	}
}

func TestFetch_LongPolling_AsksTheAPIToWaitForTheJudgesLanguages(t *testing.T) {
	api := newFakeAPI(t, reply(noTask))
	if _, err := client(t, api.server.URL, 25).Fetch(context.Background(), []string{"cpp", "py3"}, nil, nil); err != nil {
		t.Fatal(err)
	}
	got, _ := json.Marshal(api.body)
	if string(got) != `{"languages":["cpp","py3"],"waitSec":25}` {
		t.Errorf("body = %s", got)
	}
}

func TestFetch_WithoutLongPolling_DoesNotAskTheAPIToWait(t *testing.T) {
	api := newFakeAPI(t, reply(noTask))
	if _, err := client(t, api.server.URL, 0).Fetch(context.Background(), []string{"cpp"}, nil, nil); err != nil {
		t.Fatal(err)
	}
	if _, asked := api.body["waitSec"]; asked {
		t.Errorf("body = %v, want no waitSec", api.body)
	}
}

func TestFetch_AnnouncesTheFeaturesItCanRun(t *testing.T) {
	api := newFakeAPI(t, reply(noTask))
	if _, err := client(t, api.server.URL, 0).Fetch(context.Background(), []string{"cpp"}, []string{"interactive"}, nil); err != nil {
		t.Fatal(err)
	}
	got, _ := json.Marshal(api.body)
	if string(got) != `{"features":["interactive"],"languages":["cpp"]}` {
		t.Errorf("body = %s", got)
	}
}

func TestFetch_AnnouncesTheReportedVariants(t *testing.T) {
	api := newFakeAPI(t, reply(noTask))
	variants := []judge.Variant{{Language: "cpp", Toolchain: "GCC", Version: "16.2.0", Compile: []string{"/usr/bin/g++"}}}
	if _, err := client(t, api.server.URL, 0).Fetch(context.Background(), []string{"cpp"}, nil, variants); err != nil {
		t.Fatal(err)
	}
	got, _ := json.Marshal(api.body)
	if string(got) != `{"languages":["cpp"],"variants":[{"compile":["/usr/bin/g++"],"language":"cpp","toolchain":"GCC","version":"16.2.0"}]}` {
		t.Errorf("body = %s", got)
	}
}

func TestFetch_NothingQueued_ReturnsNoTask(t *testing.T) {
	api := newFakeAPI(t, reply(noTask))
	task, err := client(t, api.server.URL, 0).Fetch(context.Background(), []string{"cpp"}, nil, nil)
	if task != nil || err != nil {
		t.Errorf("Fetch = %v, %v; want nil, nil", task, err)
	}
}

func TestFetch_Task_IsReadWithItsTestcasesAndChecker(t *testing.T) {
	api := newFakeAPI(t, reply(`{"task":{`+taskFields+`,"checker":{"sha256":"abc","source":"src"},"strictOutput":true}}`))
	task, err := client(t, api.server.URL, 0).Fetch(context.Background(), []string{"cpp"}, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	want := judge.Task{
		SubmissionID: 41, ProblemID: 2, Language: "cpp", Code: "int main(){}", TimeLimitMs: 1000, MemoryLimitKb: 65536,
		Testcases:    []judge.Testcase{{ID: 7, Ordinal: 0, InputSHA256: "in", OutputSHA256: "out"}},
		Checker:      &judge.CheckerSource{SHA256: "abc", Source: "src"},
		StrictOutput: true,
	}
	got, _ := json.Marshal(task)
	wanted, _ := json.Marshal(want)
	if string(got) != string(wanted) {
		t.Errorf("task = %s\nwant   %s", got, wanted)
	}
}

func TestFetch_TaskWithARequiredFieldNull_IsAnError(t *testing.T) {
	for _, field := range []string{`"timeLimitMs":1000`, `"testcases":[{"id":7,"ordinal":0,"inputSha256":"in","outputSha256":"out"}]`, `"inputSha256":"in"`} {
		if !strings.Contains(taskFields, field) {
			t.Fatalf("%s is not in the task", field)
		}
		name := field[:strings.Index(field, ":")]
		body := `{"task":{` + strings.Replace(taskFields, field, name+`:null`, 1) + `}}`
		api := newFakeAPI(t, reply(body))
		_, err := client(t, api.server.URL, 0).Fetch(context.Background(), []string{"cpp"}, nil, nil)
		if err == nil || !strings.Contains(err.Error(), "malformed /judge/fetch response") {
			t.Errorf("%s null: error = %v", name, err)
		}
	}
}

func TestFetch_TaskFromAnOlderAPI_HasNoCheckerAndLenientOutput(t *testing.T) {
	api := newFakeAPI(t, reply(`{"task":{`+taskFields+`}}`))
	task, err := client(t, api.server.URL, 0).Fetch(context.Background(), []string{"cpp"}, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	if task.Checker != nil || task.StrictOutput {
		t.Errorf("checker = %v, strictOutput = %v", task.Checker, task.StrictOutput)
	}
}

func TestFetch_MalformedAnswer_IsAnError(t *testing.T) {
	for _, body := range []string{`not json`, `{}`, `{"task":{}}`, `{"task":{"submissionId":"forty-one"}}`} {
		api := newFakeAPI(t, reply(body))
		_, err := client(t, api.server.URL, 0).Fetch(context.Background(), []string{"cpp"}, nil, nil)
		if err == nil || !strings.Contains(err.Error(), "malformed /judge/fetch response") {
			t.Errorf("%s: error = %v", body, err)
		}
	}
}

func TestClient_HTTPError_SaysWhatTheAPIAnswered(t *testing.T) {
	api := newFakeAPI(t, func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, "judge disabled", http.StatusForbidden)
	})
	_, err := client(t, api.server.URL, 0).Fetch(context.Background(), []string{"cpp"}, nil, nil)
	if err == nil || !strings.Contains(err.Error(), "403") || !strings.Contains(err.Error(), "judge disabled") {
		t.Errorf("error = %v", err)
	}
}

func TestFetch_CancelledContext_CutsAHeldFetchShort(t *testing.T) {
	release := make(chan struct{})
	api := newFakeAPI(t, func(w http.ResponseWriter, r *http.Request) {
		select { // held like a long poll
		case <-release:
		case <-r.Context().Done():
		}
	})
	defer close(release)
	ctx, cancel := context.WithCancel(context.Background())
	time.AfterFunc(100*time.Millisecond, cancel)
	started := time.Now()
	_, err := client(t, api.server.URL, 25).Fetch(ctx, []string{"cpp"}, nil, nil)
	// The worker tells a stop from a failure by context.Canceled.
	if !errors.Is(err, context.Canceled) || time.Since(started) > 2*time.Second {
		t.Errorf("Fetch returned %v after %v; want a cancellation within 2 s", err, time.Since(started))
	}
}

func TestReport_IsSentWithItsResults(t *testing.T) {
	api := newFakeAPI(t, reply(`{}`))
	verdict := judge.CompileError
	err := client(t, api.server.URL, 0).Report(context.Background(), judge.Report{
		SubmissionID: 41, Verdict: &verdict, CompileMessage: "error",
		Results: []judge.TestResult{{TestcaseID: 7, Verdict: judge.Accepted, TimeMs: 12, MemoryKb: 3400, Score: 1, Message: "ok"}},
	})
	if err != nil {
		t.Fatal(err)
	}
	got, _ := json.Marshal(api.body)
	want := `{"compileMessage":"error","results":[{"memoryKb":3400,"message":"ok","score":1,"testcaseId":7,` +
		`"timeMs":12,"verdict":20}],"submissionId":41,"verdict":70}`
	if api.path != "/judge/report" || string(got) != want {
		t.Errorf("POST %s %s\nwant /judge/report %s", api.path, got, want)
	}
}

func TestReport_WithoutAVerdict_LeavesItOut(t *testing.T) {
	api := newFakeAPI(t, reply(`{}`))
	if err := client(t, api.server.URL, 0).Report(context.Background(), judge.Report{SubmissionID: 41}); err != nil {
		t.Fatal(err)
	}
	if _, sent := api.body["verdict"]; sent || api.body["results"] == nil {
		t.Errorf("body = %v, want no verdict and an empty results list", api.body)
	}
}

func TestReport_LongMessages_AreCutOnACharacterBoundary(t *testing.T) {
	api := newFakeAPI(t, reply(`{}`))
	// After one ASCII byte, both limits (16,000 and 1,000 bytes) fall inside an é.
	long := "a" + strings.Repeat("é", 9000)
	err := client(t, api.server.URL, 0).Report(context.Background(), judge.Report{
		SubmissionID: 41, CompileMessage: long, Results: []judge.TestResult{{Message: long}},
	})
	if err != nil {
		t.Fatal(err)
	}
	compile := api.body["compileMessage"].(string)
	message := api.body["results"].([]any)[0].(map[string]any)["message"].(string)
	if compile != "a"+strings.Repeat("é", 7999)+"\n[truncated]" || message != "a"+strings.Repeat("é", 499)+"\n[truncated]" {
		t.Errorf("compile message %d bytes, result message %d bytes", len(compile), len(message))
	}
}

func TestReport_InvalidUTF8_IsReplacedNotRefused(t *testing.T) {
	api := newFakeAPI(t, reply(`{}`))
	err := client(t, api.server.URL, 0).Report(context.Background(), judge.Report{SubmissionID: 41, CompileMessage: "a\xffb"})
	if err != nil || api.body["compileMessage"] != "a�b" {
		t.Errorf("error = %v, compileMessage = %q", err, api.body["compileMessage"])
	}
}

func TestProgress_SendsTheResultWithItsOrdinalAndTheTotal(t *testing.T) {
	api := newFakeAPI(t, reply(`{}`))
	err := client(t, api.server.URL, 0).Progress(context.Background(), 41, 2, 5,
		judge.TestResult{TestcaseID: 9, Verdict: judge.WrongAnswer})
	if err != nil {
		t.Fatal(err)
	}
	got, _ := json.Marshal(api.body)
	want := `{"result":{"memoryKb":0,"message":"","ordinal":2,"score":0,"testcaseId":9,"timeMs":0,"verdict":30},` +
		`"submissionId":41,"total":5}`
	if api.path != "/judge/progress" || string(got) != want {
		t.Errorf("POST %s %s\nwant /judge/progress %s", api.path, got, want)
	}
}

func TestDownloadTestdata_SavesTheFileAskedFor(t *testing.T) {
	api := newFakeAPI(t, reply("1 2\n"))
	destination := filepath.Join(t.TempDir(), "hash")
	if err := client(t, api.server.URL, 0).DownloadTestdata(context.Background(), 41, 7, "input", sha("1 2\n"), destination); err != nil {
		t.Fatal(err)
	}
	saved, _ := os.ReadFile(destination)
	asked, _ := json.Marshal(api.body)
	if string(saved) != "1 2\n" || string(asked) != `{"kind":"input","submissionId":41,"testcaseId":7}` {
		t.Errorf("saved %q after asking %s", saved, asked)
	}
}

func TestDownloadTestdata_Failure_LeavesNothingInTheCache(t *testing.T) {
	api := newFakeAPI(t, func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, "gone", http.StatusNotFound)
	})
	dir := t.TempDir()
	err := client(t, api.server.URL, 0).DownloadTestdata(context.Background(), 41, 7, "input", sha("1 2\n"), filepath.Join(dir, "hash"))
	entries, _ := os.ReadDir(dir)
	if err == nil || len(entries) != 0 {
		t.Errorf("error = %v, %d files left", err, len(entries))
	}
}

func TestDownloadTestdata_AnotherJudgesPartialFile_IsLeftAlone(t *testing.T) {
	api := newFakeAPI(t, reply("1 2\n"))
	destination := filepath.Join(t.TempDir(), "hash")
	// Another judge sharing the cache is downloading the same file.
	if err := os.WriteFile(destination+".part", []byte("1 "), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := client(t, api.server.URL, 0).DownloadTestdata(context.Background(), 41, 7, "input", sha("1 2\n"), destination); err != nil {
		t.Fatal(err)
	}
	if theirs, err := os.ReadFile(destination + ".part"); string(theirs) != "1 " {
		t.Errorf("the other judge's partial file is now %q (%v)", theirs, err)
	}
}

// trickle sends body one byte every interval.
func trickle(body string, interval time.Duration) func(http.ResponseWriter, *http.Request) {
	return func(w http.ResponseWriter, r *http.Request) {
		for i := range len(body) {
			_, _ = io.WriteString(w, body[i:i+1])
			w.(http.Flusher).Flush()
			select {
			case <-time.After(interval):
			case <-r.Context().Done():
				return
			}
		}
	}
}

func TestDownloadTestdata_SlowButSteadyFile_IsNotCutOff(t *testing.T) {
	// 10 bytes 50 ms apart: half a second in all, never 200 ms without data.
	api := newFakeAPI(t, trickle("0123456789", 50*time.Millisecond))
	destination := filepath.Join(t.TempDir(), "hash")
	c := newClient(api.server.URL, "secret", 0, 200*time.Millisecond)
	if err := c.DownloadTestdata(context.Background(), 41, 7, "input", sha("0123456789"), destination); err != nil {
		t.Error(err)
	}
}

func TestDownloadTestdata_FileThatStalls_FailsAndLeavesNothingInTheCache(t *testing.T) {
	// One byte, then 5 s of silence: far past the 200 ms the client waits.
	api := newFakeAPI(t, trickle("01", 5*time.Second))
	dir := t.TempDir()
	c := newClient(api.server.URL, "secret", 0, 200*time.Millisecond)
	err := c.DownloadTestdata(context.Background(), 41, 7, "input", sha("01"), filepath.Join(dir, "hash"))
	entries, _ := os.ReadDir(dir)
	if err == nil || !strings.Contains(err.Error(), "no answer from the API") || len(entries) != 0 {
		t.Errorf("error = %v, %d files left", err, len(entries))
	}
}

func TestFetch_APISilentPastTheTimeout_IsAnError(t *testing.T) {
	api := newFakeAPI(t, func(_ http.ResponseWriter, r *http.Request) {
		select { // never answers in time
		case <-time.After(5 * time.Second):
		case <-r.Context().Done():
		}
	})
	_, err := newClient(api.server.URL, "secret", 0, 200*time.Millisecond).Fetch(context.Background(), []string{"cpp"}, nil, nil)
	if err == nil || !strings.Contains(err.Error(), "no answer from the API") {
		t.Errorf("error = %v", err)
	}
}

func TestDownloadTestdata_SlowHeadersThenSlowBody_IsNotCutOff(t *testing.T) {
	// 150 ms to answer, 150 ms more to the first byte: never 200 ms of silence.
	api := newFakeAPI(t, func(w http.ResponseWriter, r *http.Request) {
		time.Sleep(150 * time.Millisecond)
		w.WriteHeader(http.StatusOK)
		w.(http.Flusher).Flush()
		time.Sleep(150 * time.Millisecond)
		_, _ = io.WriteString(w, "01")
	})
	destination := filepath.Join(t.TempDir(), "hash")
	c := newClient(api.server.URL, "secret", 0, 200*time.Millisecond)
	if err := c.DownloadTestdata(context.Background(), 41, 7, "input", sha("01"), destination); err != nil {
		t.Error(err)
	}
}

func TestReport_RedirectedToAPageThatAnswers_IsAnError(t *testing.T) {
	// A proxy sending the judge to its login page: the API never saw the report.
	api := newFakeAPI(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/judge/report" {
			http.Redirect(w, r, "/login", http.StatusFound)
			return
		}
		_, _ = io.WriteString(w, "<html>sign in</html>")
	})
	err := client(t, api.server.URL, 0).Report(context.Background(), judge.Report{SubmissionID: 41})
	if err == nil || !strings.Contains(err.Error(), "302") {
		t.Errorf("error = %v, want one naming the redirect", err)
	}
}

func TestPost_TimeSpentBetweenReads_DoesNotCountAsSilence(t *testing.T) {
	// Far more than the connection buffers: most of it is still to be read.
	api := newFakeAPI(t, reply(strings.Repeat("x", 4<<20)))
	c := newClient(api.server.URL, "secret", 0, 200*time.Millisecond)
	response, err := c.post(context.Background(), "/judge/testdata", map[string]any{})
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	first := make([]byte, 1)
	if _, err := io.ReadFull(response.Body, first); err != nil {
		t.Fatal(err)
	}
	time.Sleep(300 * time.Millisecond) // e.g. writing to a slow cache volume
	if _, err := io.ReadAll(response.Body); err != nil {
		t.Errorf("reading the rest: %v", err)
	}
}

func TestDownloadTestdata_FileThatDoesNotMatchItsHash_FailsAndLeavesNothingInTheCache(t *testing.T) {
	api := newFakeAPI(t, reply("1 2\n"))
	dir := t.TempDir()
	err := client(t, api.server.URL, 0).DownloadTestdata(context.Background(), 41, 7, "input", sha("3 4\n"), filepath.Join(dir, "hash"))
	entries, _ := os.ReadDir(dir)
	if err == nil || !strings.Contains(err.Error(), "SHA-256") || len(entries) != 0 {
		t.Errorf("error = %v, %d files left", err, len(entries))
	}
}
