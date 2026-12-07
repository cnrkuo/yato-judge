package main

import (
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestParseArgs_ConfigAndOnce_AreRead(t *testing.T) {
	got, _, ok := parseArgs([]string{"--config", "/etc/judge.json", "--once"}, io.Discard)
	if !ok || got != (options{configPath: "/etc/judge.json", once: true}) {
		t.Errorf("parseArgs = %+v, %v", got, ok)
	}
}

func TestParseArgs_NoArguments_RunWithTheDefaults(t *testing.T) {
	if got, _, ok := parseArgs(nil, io.Discard); !ok || got != (options{}) {
		t.Errorf("parseArgs = %+v, %v", got, ok)
	}
}

func TestParseArgs_Help_PrintsUsageAndExitsSuccessfully(t *testing.T) {
	for _, flag := range []string{"--help", "-h"} {
		var usage strings.Builder
		_, status, ok := parseArgs([]string{flag}, &usage)
		if ok || status != 0 || !strings.Contains(usage.String(), "Usage:") {
			t.Errorf("%s: continue %v, status %d, usage %q", flag, ok, status, usage.String())
		}
	}
}

func TestParseArgs_UnknownOrIncompleteArguments_ExitWithUsageError(t *testing.T) {
	for _, args := range [][]string{{"--verbose"}, {"--config"}} {
		if _, status, ok := parseArgs(args, io.Discard); ok || status != 2 {
			t.Errorf("%q: continue %v, status %d", args, ok, status)
		}
	}
}

func TestPrepareDirs_WorkIsTraversableAndCacheIsPrivate(t *testing.T) {
	root := t.TempDir()
	work, cache := filepath.Join(root, "a", "work"), filepath.Join(root, "b", "cache")
	if err := prepareDirs(work, cache); err != nil {
		t.Fatal(err)
	}
	workInfo, _ := os.Stat(work)
	cacheInfo, _ := os.Stat(cache)
	if workInfo == nil || cacheInfo == nil || workInfo.Mode().Perm() != 0o711 || cacheInfo.Mode().Perm() != 0o700 {
		t.Errorf("work %v, cache %v; want 0711 and 0700", workInfo, cacheInfo)
	}
}
