// Package api is the client for the judge.* procedures of the API contract
// (packages/contract/src/contract.ts): JSON POSTs authenticated with the
// judge's bearer token.
package api

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/cnrkuo/yato-judge/judge/internal/judge"
)

// Client talks to one API.
type Client struct {
	http         *http.Client
	timeout      time.Duration
	base         string
	token        string
	fetchWaitSec int
}

// New makes a client for the API at baseURL ("http(s)://host[:port][/prefix]").
// fetchWaitSec is how long the API may hold one fetch open while no
// submission is waiting (long polling); 0 asks without waiting.
func New(baseURL, token string, fetchWaitSec int) (*Client, error) {
	if !strings.HasPrefix(baseURL, "http://") && !strings.HasPrefix(baseURL, "https://") {
		return nil, errors.New("api_url must start with http:// or https://")
	}
	wait := max(fetchWaitSec, 0)
	// A held fetch must outlast its wait, with room for a slow network.
	return newClient(baseURL, token, wait, time.Duration(max(60, wait+30))*time.Second), nil
}

func newClient(baseURL, token string, fetchWaitSec int, timeout time.Duration) *Client {
	return &Client{
		// A redirect is answered as an HTTP error, not followed: the API
		// never redirects, and a page it leads to (a proxy's login) cannot
		// have taken the call.
		http:         &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
		timeout:      timeout,
		base:         strings.TrimRight(baseURL, "/"),
		token:        token,
		fetchWaitSec: fetchWaitSec,
	}
}

// post sends body as JSON to procedure and returns the response, which the
// caller must close. A status outside 2xx is an error. The API may stay
// silent for at most c.timeout at a time, before it answers or within one
// read of its answer: a large testdata file may take far longer in all.
func (c *Client) post(ctx context.Context, procedure string, body any) (*http.Response, error) {
	// encoding/json replaces invalid UTF-8 (e.g. in compiler output) rather than failing.
	data, err := json.Marshal(body)
	if err != nil {
		return nil, err
	}
	url := c.base + procedure
	ctx, cancel := context.WithCancelCause(ctx)
	silent := fmt.Errorf("no answer from the API for %v", c.timeout)
	timer := time.AfterFunc(c.timeout, func() { cancel(silent) })
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(data))
	if err == nil {
		request.Header.Set("Authorization", "Bearer "+c.token)
		request.Header.Set("Content-Type", "application/json")
		var response *http.Response
		if response, err = c.http.Do(request); err == nil {
			timer.Stop() // the answer has begun; each read times its own wait
			response.Body = &watchedBody{response.Body, timer, c.timeout, cancel}
			return checkStatus(url, response)
		}
		err = fmt.Errorf("POST %s failed: %w", url, err)
	}
	timer.Stop()
	cancel(nil)
	return nil, err
}

// checkStatus closes response and returns an error if its status is outside 2xx.
func checkStatus(url string, response *http.Response) (*http.Response, error) {
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		defer response.Body.Close()
		text, _ := io.ReadAll(io.LimitReader(response.Body, 4096))
		return nil, fmt.Errorf("POST %s returned HTTP %d: %s", url, response.StatusCode, truncated(string(text), 300))
	}
	return response, nil
}

// watchedBody is an answer whose every read gives the API another timeout.
// Only the reads are timed: what the caller does between them (writing to a
// slow disk) is no silence of the API's.
type watchedBody struct {
	io.ReadCloser
	timer   *time.Timer
	timeout time.Duration
	cancel  context.CancelCauseFunc
}

func (b *watchedBody) Read(p []byte) (int, error) {
	b.timer.Reset(b.timeout)
	n, err := b.ReadCloser.Read(p)
	b.timer.Stop()
	return n, err
}

func (b *watchedBody) Close() error {
	b.timer.Stop()
	b.cancel(nil)
	return b.ReadCloser.Close()
}

// call posts body to procedure and reads the whole answer.
func (c *Client) call(ctx context.Context, procedure string, body any) ([]byte, error) {
	response, err := c.post(ctx, procedure, body)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()
	data, err := io.ReadAll(response.Body)
	if err != nil {
		return nil, fmt.Errorf("POST %s failed: %w", procedure, err)
	}
	return data, nil
}

// Fetch claims the next queued submission in one of languages, or returns
// nil when none is queued. features says what this judge can run; an
// interactive submission goes only to a judge that names it. toolchains are
// the detected default tool versions. When long polling, the API answers as
// soon as one is queued, or empty once fetchWaitSec is up. Cancelling ctx cuts
// it short.
func (c *Client) Fetch(ctx context.Context, languages, features []string, toolchains []judge.Toolchain) (*judge.Task, error) {
	body := map[string]any{"languages": languages}
	if len(features) > 0 {
		body["features"] = features
	}
	if len(toolchains) > 0 {
		body["toolchains"] = toolchains
	}
	if c.fetchWaitSec > 0 {
		body["waitSec"] = c.fetchWaitSec
	}
	data, err := c.call(ctx, "/judge/fetch", body)
	if err != nil {
		return nil, err
	}
	task, err := parseTask(data)
	if err != nil {
		return nil, fmt.Errorf("malformed /judge/fetch response: %w", err)
	}
	return task, nil
}

var (
	requiredTaskFields     = []string{"submissionId", "problemId", "language", "code", "timeLimitMs", "memoryLimitKb", "testcases"}
	requiredTestcaseFields = []string{"id", "ordinal", "inputSha256", "outputSha256"}
)

// parseTask reads {"task": …}. An older API sends neither checker nor strictOutput.
func parseTask(data []byte) (*judge.Task, error) {
	var answer map[string]json.RawMessage
	if err := json.Unmarshal(data, &answer); err != nil {
		return nil, err
	}
	raw, ok := answer["task"]
	if !ok {
		return nil, errors.New(`no "task"`)
	}
	if string(raw) == "null" {
		return nil, nil
	}
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(raw, &fields); err != nil {
		return nil, err
	}
	if err := requireFields(fields, requiredTaskFields); err != nil {
		return nil, err
	}
	var testcases []map[string]json.RawMessage
	if err := json.Unmarshal(fields["testcases"], &testcases); err != nil {
		return nil, err
	}
	for _, testcase := range testcases {
		if err := requireFields(testcase, requiredTestcaseFields); err != nil {
			return nil, err
		}
	}
	var task judge.Task
	if err := json.Unmarshal(raw, &task); err != nil {
		return nil, err
	}
	return &task, nil
}

// requireFields says which of names object lacks; null counts as absent
// (Go would decode it as a zero value: no testcases, a time limit of 0).
func requireFields(object map[string]json.RawMessage, names []string) error {
	for _, name := range names {
		if value, ok := object[name]; !ok || string(value) == "null" {
			return fmt.Errorf("%q is missing or null", name)
		}
	}
	return nil
}

// truncated cuts text to at most limit bytes without splitting a UTF-8 sequence.
func truncated(text string, limit int) string {
	if len(text) <= limit {
		return text
	}
	end := limit
	for end > 0 && text[end]&0xC0 == 0x80 {
		end--
	}
	return text[:end] + "\n[truncated]"
}

func resultJSON(result judge.TestResult) map[string]any {
	return map[string]any{
		"testcaseId": result.TestcaseID,
		"verdict":    int(result.Verdict),
		"timeMs":     result.TimeMs,
		"memoryKb":   result.MemoryKb,
		"score":      result.Score,
		"message":    truncated(result.Message, 1000),
	}
}

// Progress tells the API one testcase of a running submission is done
// (ordinal of total), for the pages watching it. Nothing depends on it arriving.
func (c *Client) Progress(ctx context.Context, submissionID, ordinal, total int, result judge.TestResult) error {
	entry := resultJSON(result)
	entry["ordinal"] = ordinal
	_, err := c.call(ctx, "/judge/progress", map[string]any{"submissionId": submissionID, "total": total, "result": entry})
	return err
}

// Report sends a submission's final report.
func (c *Client) Report(ctx context.Context, report judge.Report) error {
	results := make([]map[string]any, 0, len(report.Results))
	for _, result := range report.Results {
		results = append(results, resultJSON(result))
	}
	body := map[string]any{
		"submissionId":   report.SubmissionID,
		"compileMessage": truncated(report.CompileMessage, 16000),
		"results":        results,
	}
	if report.Verdict != nil {
		body["verdict"] = int(*report.Verdict)
	}
	_, err := c.call(ctx, "/judge/report", body)
	return err
}

// DownloadTestdata saves one testcase file ("input" or "output") of
// submissionID, whose SHA-256 is hash, at destination. It streams to a
// temporary file of its own and renames it only once the content matches hash,
// so the cache never holds a truncated or wrong file, and judges sharing the
// cache never write to the same file.
func (c *Client) DownloadTestdata(ctx context.Context, submissionID, testcaseID int, kind, hash, destination string) error {
	body := map[string]any{"submissionId": submissionID, "testcaseId": testcaseID, "kind": kind}
	response, err := c.post(ctx, "/judge/testdata", body)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	file, err := os.CreateTemp(filepath.Dir(destination), filepath.Base(destination)+".part-*")
	if err != nil {
		return fmt.Errorf("cannot write in %s: %w", filepath.Dir(destination), err)
	}
	partial := file.Name()
	digest := sha256.New()
	_, err = io.Copy(io.MultiWriter(file, digest), response.Body)
	if closeErr := file.Close(); err == nil {
		err = closeErr
	}
	if got := hex.EncodeToString(digest.Sum(nil)); err == nil && got != hash {
		err = fmt.Errorf("its SHA-256 is %s, not %s", got, hash)
	}
	if err == nil {
		err = os.Rename(partial, destination)
	}
	if err != nil {
		_ = os.Remove(partial)
		return fmt.Errorf("cannot save testdata %d (%s): %w", testcaseID, kind, err)
	}
	return nil
}
