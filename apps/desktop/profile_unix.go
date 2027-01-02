//go:build unix

package main

import (
	"fmt"
	"log"
	"os"
	"os/signal"
	"path/filepath"
	"runtime"
	"runtime/debug"
	"runtime/pprof"
	"slices"
	"syscall"
	"time"
)

// profileOnAsk writes what the app weighs when it is asked to (D1317):
//
//	kill -USR1 <the app's process id>
//
// A heap profile, ten seconds of CPU and a page of counts go into dir, this
// Mac's own folder, for the person who asked; nothing is measured until then
// and nothing is sent anywhere. They hold function names, sizes and counts,
// never a message, a title or a path of the person's. counts runs on the main
// thread.
func profileOnAsk(dir string, counts func() string) {
	asked := make(chan os.Signal, 1)
	signal.Notify(asked, syscall.SIGUSR1)
	go func() {
		for range asked {
			if at, err := writeProfile(dir, counts(), profileFor); err != nil {
				log.Printf("ducter: could not write its profile: %v", err)
			} else {
				log.Printf("ducter: its profile is in %s", at)
			}
		}
	}()
}

const (
	profileFor   = 10 * time.Second
	profilesKept = 5
)

func writeProfile(dir, counts string, cpu time.Duration) (string, error) {
	at := filepath.Join(dir, time.Now().UTC().Format("2006-01-02T15-04-05Z"))
	if err := os.MkdirAll(at, 0o700); err != nil {
		return "", err
	}
	runtime.GC() // what is held, not what waits to be let go
	var m runtime.MemStats
	runtime.ReadMemStats(&m)
	mb := func(n uint64) uint64 { return n >> 20 }
	text := fmt.Sprintf("held by Go: %d MB in %d objects\ntaken from the system: %d MB, %d MB of it given back\nalloced since it started: %d MB in %d collections\nthreads of work: %d\n\n%s",
		mb(m.HeapAlloc), m.HeapObjects, mb(m.Sys), mb(m.HeapReleased), mb(m.TotalAlloc), m.NumGC, runtime.NumGoroutine(), counts)
	if info, ok := debug.ReadBuildInfo(); ok {
		text += "\n" + info.GoVersion + "\n"
	}
	if err := os.WriteFile(filepath.Join(at, "counts.txt"), []byte(text), 0o600); err != nil {
		return "", err
	}
	if err := profileFile(filepath.Join(at, "heap.pprof"), func(f *os.File) error { return pprof.Lookup("heap").WriteTo(f, 0) }); err != nil {
		return "", err
	}
	if err := profileFile(filepath.Join(at, "cpu.pprof"), func(f *os.File) error {
		if err := pprof.StartCPUProfile(f); err != nil {
			return err
		}
		time.Sleep(cpu)
		pprof.StopCPUProfile()
		return nil
	}); err != nil {
		return "", err
	}
	// The newest few stay.
	old, _ := filepath.Glob(filepath.Join(dir, "*Z"))
	slices.Sort(old)
	for _, p := range old[:max(0, len(old)-profilesKept)] {
		_ = os.RemoveAll(p)
	}
	return at, nil
}

func profileFile(path string, write func(*os.File) error) error {
	f, err := os.OpenFile(path, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	defer f.Close()
	return write(f)
}
