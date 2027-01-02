//go:build unix

package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestProfileIsWrittenHereAndOnlyTheNewestStay(t *testing.T) {
	dir := t.TempDir()
	for _, n := range []string{"2026-01-01T00-00-00Z", "2026-01-02T00-00-00Z", "2026-01-03T00-00-00Z", "2026-01-04T00-00-00Z", "2026-01-05T00-00-00Z"} {
		if err := os.Mkdir(filepath.Join(dir, n), 0o700); err != nil {
			t.Fatal(err)
		}
	}
	at, err := writeProfile(dir, "builds: 3\n", time.Millisecond)
	if err != nil {
		t.Fatal(err)
	}
	for _, n := range []string{"heap.pprof", "cpu.pprof", "counts.txt"} {
		if st, err := os.Stat(filepath.Join(at, n)); err != nil || st.Mode().Perm() != 0o600 {
			t.Fatalf("%s: %v %v", n, st, err)
		}
	}
	if b, _ := os.ReadFile(filepath.Join(at, "counts.txt")); !strings.Contains(string(b), "builds: 3") {
		t.Fatalf("the counts are missing:\n%s", b)
	}
	if left, _ := filepath.Glob(filepath.Join(dir, "*")); len(left) != profilesKept || filepath.Base(left[0]) != "2026-01-02T00-00-00Z" {
		t.Fatalf("kept %v", left)
	}
}
