//go:build darwin || linux

package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"image/png"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/client"
	"github.com/wey-gu/ducter/apps/desktop/internal/hints"
	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/local"
	"github.com/wey-gu/ducter/apps/desktop/internal/move"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
	"github.com/wey-gu/ducter/apps/desktop/internal/remote"
	"github.com/wey-gu/ducter/apps/desktop/internal/store"
	"github.com/wey-gu/ducter/apps/desktop/internal/theme"
	"github.com/wey-gu/ducter/apps/desktop/internal/views"
)

// The window through a real move (D1211): two real Ducters from this checkout, scripted model, scratch
// folders, no window opened. What only this catches: the app and the door's own words, tokens and stops
// disagreeing. Run by hand where they change: DUCTER_MOVE_LIVE=1 go test . -run MoveLive -v (needs bun).

type liveWin chan func()

func (w liveWin) Update(fn func()) { w <- fn }

type live struct {
	t         *testing.T
	dir       string
	env       []string
	cli       string
	win       liveWin
	app       *views.App
	tt        *ui.Tester
	seen      []string // every page the window showed, in order
	shots     string
	cancel    func()
	here, far int
}

func livePort(t *testing.T) int {
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	return l.Addr().(*net.TCPAddr).Port
}

func newLive(t *testing.T) *live {
	if os.Getenv("DUCTER_MOVE_LIVE") == "" {
		t.Skip("DUCTER_MOVE_LIVE is not set")
	}
	bun, err := exec.LookPath("bun")
	if err != nil {
		t.Skip("no bun")
	}
	// Not t.TempDir: a killed Ducter's children may still write while it is removed.
	dir, err := os.MkdirTemp("", "ducter-move-live-")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	main, _ := filepath.Abs("../../packages/cli/src/main.ts")
	l := &live{t: t, dir: dir, cli: filepath.Join(dir, "ducter"), win: make(liveWin, 4096), here: livePort(t), far: livePort(t), shots: os.Getenv("DUCTER_SHOTS_DIR")}
	for _, d := range []string{"home", "bin"} {
		_ = os.MkdirAll(filepath.Join(dir, d), 0o755)
	}
	sh := func(path, body string) { _ = os.WriteFile(path, []byte("#!/bin/sh\n"+body+"\n"), 0o755) }
	sh(l.cli, fmt.Sprintf("exec %q %q \"$@\"", bun, main))
	sh(filepath.Join(dir, "bin/claude"), `[ "$1" = auth ] && echo '{"loggedIn":true}' || echo "2.1.0 (Claude Code)"`)
	for _, x := range []string{"codex", "pi", "gemini", "gh"} {
		sh(filepath.Join(dir, "bin", x), "exit 1")
	}
	for k, v := range map[string]string{
		"HOME": filepath.Join(dir, "home"), "PATH": filepath.Join(dir, "bin") + ":" + filepath.Dir(bun) + ":/usr/bin:/bin", "SHELL": "/bin/sh",
		"DUCTER_SCRIPTED_MODEL": "1", "DUCTER_HOLDER": "off", "DUCTER_MEMORY": "off", "DUCTER_PUSH": "off", "DUCTER_LOCALE": "en",
		"DUCTER_SAVED_KEY": "file", "GH_CONFIG_DIR": filepath.Join(dir, "gh"), "DUCTER_PORT": fmt.Sprint(l.here), "DUCTER_DATA_DIR": filepath.Join(dir, "here"),
	} {
		t.Setenv(k, v)
	}
	t.Setenv("DUCTER_URL", "")
	return l
}

// other runs the computer over there: a plain `ducter up`.
func (l *live) other() {
	cmd := exec.Command(l.cli, "up", "--headless", "--no-desktop", "--port", fmt.Sprint(l.far), "--data-dir", filepath.Join(l.dir, "far"))
	for _, e := range os.Environ() {
		if !strings.HasPrefix(e, "DUCTER_PORT=") && !strings.HasPrefix(e, "DUCTER_DATA_DIR=") {
			cmd.Env = append(cmd.Env, e)
		}
	}
	out, _ := os.Create(filepath.Join(l.dir, "far.log"))
	cmd.Stdout, cmd.Stderr = out, out
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	if err := cmd.Start(); err != nil {
		l.t.Fatal(err)
	}
	l.t.Cleanup(func() {
		_ = syscall.Kill(-cmd.Process.Pid, syscall.SIGTERM) // the group this test made
		done := make(chan struct{})
		go func() { _ = cmd.Wait(); close(done) }()
		select {
		case <-done:
		case <-time.After(5 * time.Second):
			_ = syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
		}
	})
}

// open is the app, as main puts it together.
func (l *live) open() *local.Host {
	theme.LoadFonts()
	dataDir, port := hints.DataDir(), local.Port()
	app := views.New(store.New(), theme.Pebble(), i18n.New(i18n.EN))
	app.Win, app.Local = l.win, hints.Open(filepath.Join(l.dir, "hints"))
	app.Pair = func(string, string) error { return nil }
	mk := func() *local.Host {
		return &local.Host{Supervisor: &local.Supervisor{CLI: l.cli, DataDir: dataDir, Port: port, Locale: "en"}, Scratch: filepath.Join(l.dir, "fix")}
	}
	var host *local.Host
	url, token := target()
	if url == client.DefaultURL() {
		host = mk()
		app.Backend = host
	}
	var moves *moveLink
	here := move.New(func() (string, string) { return move.Local(port), "" }, func() { moves.said() })
	app.Move = views.MoveHands{Here: here, Address: move.Local(port), Plan: func() (move.Plan, error) { return host.MovePlan() },
		NewHere: func() bool { return move.NewHere(dataDir) }, Away: func() bool { return move.Away(dataDir) },
		StandIn: func() bool { return local.StandIn(port, time.Second) }}
	c := client.New(client.Options{URL: url, Token: token, Locale: "en",
		Cursor:   func() int64 { ch := make(chan int64, 1); l.win.Update(func() { ch <- app.S.Cursor }); return <-ch },
		OnFrame:  func(f protocol.ServerFrame) { l.win.Update(func() { app.Receive(f) }) },
		OnStatus: func(st client.Status, err error) { l.win.Update(func() { app.Linked(st, err) }) },
	})
	app.Send, app.URL, app.RetryNow, app.NextAttempt = c.Send, c.URL(), c.RetryNow, c.NextAttempt
	moves = &moveLink{app: app, c: c, here: here, dataDir: dataDir, win: l.win, forget: func() {}, cli: func(remote.Saved) {},
		host: func() *local.Host {
			if host == nil {
				host = mk()
			}
			return host
		}}
	ctx, cancel := context.WithCancel(context.Background())
	l.cancel = cancel
	l.t.Cleanup(func() {
		cancel()
		if host != nil {
			host.Stop(8 * time.Second)
		}
	})
	moves.start(ctx)
	if token != "" {
		moves.follow(ctx)
		go moves.keepPointing()
	}
	app.StartLocal()
	go c.Run(ctx)
	l.app = app
	l.tt = ui.NewTesterWith(app.View, 1150, 1000, ui.TesterOptions{})
	return host
}

func (l *live) texts() string {
	s := strings.Join(l.tt.Texts(), "\n")
	return strings.NewReplacer("\u00a0", " ", "\u2060", "").Replace(s)
}

// step is a tenth of a second of the window: what came is applied, a frame is drawn, what it shows noted.
func (l *live) step() {
	if l.tt == nil {
		time.Sleep(50 * time.Millisecond)
		return
	}
	for {
		select {
		case fn := <-l.win:
			fn()
			continue
		default:
		}
		break
	}
	l.tt.Advance(50 * time.Millisecond)
	l.tt.Frame()
	all := l.texts()
	for _, bad := range []string{"stopped", "Can't reach", "Reconnecting", "not connected", "Try again"} {
		if strings.Contains(all, bad) && len(l.seen) > 0 && l.seen[len(l.seen)-1] != "!"+bad {
			l.seen = append(l.seen, "!"+bad)
			l.shot("bad-" + strings.ReplaceAll(bad, " ", "-"))
		}
	}
	for _, p := range []string{"Hi, I'm Ducter", "Enter these on your old computer", "The old computer is connected", "Moving in", "Checking every piece", "Everything checks out", "Starting here", "I'm here",
		"Moving to the new computer", "Moving back to this Mac", "The move broke off", "I've let go here", "One step left", "I've moved", "Back on this Mac", "Talk to Ducter"} {
		if strings.Contains(all, p) && (len(l.seen) == 0 || l.seen[len(l.seen)-1] != p) {
			l.seen = append(l.seen, p)
			l.shot(fmt.Sprintf("%02d", len(l.seen)))
		}
	}
	time.Sleep(20 * time.Millisecond)
}

func (l *live) shot(name string) {
	if l.shots == "" {
		return
	}
	f, err := os.Create(filepath.Join(l.shots, "live-"+l.t.Name()+"-"+name+".png"))
	if err == nil {
		_ = png.Encode(f, l.tt.Image())
		_ = f.Close()
	}
}

func (l *live) until(what string, ok func() bool) {
	l.t.Helper()
	for end := time.Now().Add(60 * time.Second); time.Now().Before(end); {
		l.step()
		if ok() {
			return
		}
	}
	far, _ := os.ReadFile(filepath.Join(l.dir, "far.log"))
	near, _ := os.ReadFile(filepath.Join(l.dir, "here", "app.log"))
	l.t.Fatalf("timed out: %s\nseen %q\nshows %q\nfar: %s\nhere: %s", what, l.seen, l.tt.Texts(), tail(far), tail(near))
}

func tail(b []byte) string { return string(b[max(0, len(b)-2500):]) }

func (l *live) shows(s string) {
	l.t.Helper()
	l.until("it shows "+s, func() bool { return strings.Contains(l.texts(), s) })
}

func (l *live) click(s string) {
	l.t.Helper()
	l.shows(s)
	for range 10 {
		l.step() // it has settled
	}
	if err := l.tt.Click(s); err != nil {
		l.t.Fatalf("click %q: %v in %q", s, err, l.tt.Texts())
	}
	l.step()
}

func (l *live) write(field, text string) {
	l.t.Helper()
	l.shows(field)
	r, _ := l.tt.Find(field)
	l.tt.ClickAt(r.X+20, r.Y+r.H+24) // the field under its label
	l.step()
	l.tt.Type(text)
	l.step()
}

// door is a page's own words to a Ducter over there.
func (l *live) door(port int, verb string) move.View {
	method, body := "GET", io.Reader(nil)
	if verb != "" {
		method, body = "POST", bytes.NewBufferString(verb)
	}
	req, _ := http.NewRequest(method, move.Local(port)+move.Path, body)
	var v move.View
	if r, err := http.DefaultClient.Do(req); err == nil {
		defer r.Body.Close()
		_ = json.NewDecoder(r.Body).Decode(&v)
	}
	return v
}

func (l *live) farAt(at string) {
	l.t.Helper()
	l.until("over there: "+at, func() bool { v := l.door(l.far, ""); return v.Arrive()+v.Leave() == at })
}

func (l *live) say(port int, text string) {
	l.t.Helper()
	ready := make(chan struct{}, 1)
	c := client.New(client.Options{URL: fmt.Sprintf("ws://127.0.0.1:%d/ws", port), Locale: "en", Cursor: func() int64 { return 0 },
		OnFrame: func(f protocol.ServerFrame) {
			if f.T == "welcome" {
				select {
				case ready <- struct{}{}:
				default:
				}
			}
		}, OnStatus: func(client.Status, error) {}})
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go c.Run(ctx)
	select {
	case <-ready:
	case <-time.After(20 * time.Second):
		l.t.Fatal("no welcome over there")
	}
	c.Send(map[string]any{"t": "send", "text": text, "clientId": "live-1"})
	time.Sleep(1500 * time.Millisecond)
}

func (l *live) flashes() {
	l.t.Helper()
	for _, s := range l.seen {
		if strings.HasPrefix(s, "!") {
			l.t.Errorf("the window said %q on the way: %q", s[1:], l.seen)
			return
		}
	}
	l.t.Logf("pages: %q", l.seen)
}

// This Mac's Ducter goes to another computer and comes back; the window goes along both times.
func TestMoveLiveThereAndBack(t *testing.T) {
	l := newLive(t)
	l.other()
	l.farAt("choose")
	_ = os.MkdirAll(filepath.Join(l.dir, "here"), 0o755)
	l.open()
	l.click("Start fresh")
	// No name page where Nowledge Mem is on the computer (it holds one already).
	l.until("a name, or the conversation", func() bool {
		return strings.Contains(l.texts(), "Keep Ducter") || strings.Contains(l.texts(), "Talk to Ducter")
	})
	if strings.Contains(l.texts(), "Keep Ducter") {
		l.click("Keep Ducter")
	}
	l.shows("Talk to Ducter")
	l.say(l.here, "remember the blue door")
	l.seen = nil

	v := l.door(l.far, fmt.Sprintf(`{"do":"wait","address":"%s","exact":true}`, move.Local(l.far)))
	l.app.OpenSettings()
	l.click("Where it runs")
	l.click("Move to another computer")
	l.shows("Nothing changes yet.")
	l.click("Continue")
	l.write("Address", v.Arriving.Address)
	l.write("Code", v.Arriving.Code)
	l.click("Start the move")
	l.shows("I've moved")
	l.click("Back to the conversation")
	l.shows("Talk to Ducter")
	if l.app.Backend != nil || l.app.Status != client.Connected {
		t.Fatalf("not over there: %v", l.app.Status)
	}
	l.flashes()

	// The app closed and opened again is over there.
	if u, tok := target(); !strings.Contains(u, fmt.Sprint(l.far)) || tok == "" {
		t.Fatalf("it would open on %s", u)
	}

	l.seen = nil
	l.app.OpenSettings()
	l.click("Where it runs")
	l.click("Move back to this Mac")
	l.click("Move back")
	l.until("it is back", func() bool { return l.app.Backend != nil && l.app.Status == client.Connected })
	l.shows("I'm here")
	l.flashes()
}

// A new Mac: Bring my Ducter here, and the old one sends it.
func TestMoveLiveArrives(t *testing.T) {
	l := newLive(t)
	l.other()
	l.farAt("choose")
	l.say(l.far, "remember the blue door")
	l.open()
	l.click("Bring my Ducter here")
	l.shows("Waiting for the old computer.")
	v := l.door(l.here, "")
	l.door(l.far, fmt.Sprintf(`{"do":"go","address":%q,"code":%q}`, v.Arriving.Address, v.Arriving.Code))
	l.shows("I'm here")
	l.until("connected", func() bool { return l.app.Status == client.Connected })
	l.flashes()
}

// Quit on the way, its Ducter stopped with it, and opened again: it is where the move got to by then,
// and ends up over there by itself.
func TestMoveLiveQuitOnTheWay(t *testing.T) {
	l := newLive(t)
	l.other()
	l.farAt("choose")
	_ = os.MkdirAll(filepath.Join(l.dir, "here"), 0o755)
	host := l.open()
	l.click("Start fresh")
	l.until("a name, or the conversation", func() bool {
		return strings.Contains(l.texts(), "Keep Ducter") || strings.Contains(l.texts(), "Talk to Ducter")
	})
	if strings.Contains(l.texts(), "Keep Ducter") {
		l.click("Keep Ducter")
	}
	l.shows("Talk to Ducter")
	l.say(l.here, "remember the blue door")
	v := l.door(l.far, fmt.Sprintf(`{"do":"wait","address":"%s","exact":true}`, move.Local(l.far)))
	l.door(l.here, fmt.Sprintf(`{"do":"go","address":%q,"code":%q}`, v.Arriving.Address, v.Arriving.Code))
	l.shows("Moving to the new computer")
	l.cancel()
	host.Stop(8 * time.Second)
	time.Sleep(2 * time.Second)

	l.seen = nil
	again := l.open()
	l.until("over there, or able to go on", func() bool {
		return l.app.Backend == nil && l.app.Status == client.Connected || strings.Contains(l.texts(), "Send it again")
	})
	if l.app.Backend != nil { // it broke off: nothing is lost, and staying works
		l.click("Stay on this Mac")
		l.until("home again", func() bool { return l.app.Status == client.Connected })
	} else {
		l.click("Back to the conversation")
	}
	l.shows("Talk to Ducter")
	l.flashes()

	if l.app.Backend != nil {
		return
	}
	// Closed with what points the way (a child here: no LaunchAgent in a test) and opened once more: it
	// is there again, and the page knows it goes with the app.
	l.cancel()
	again.Stop(8 * time.Second)
	if local.StandIn(l.here, time.Second) {
		t.Fatal("still there: this test proves nothing")
	}
	l.open()
	l.until("it points the way again", func() bool { return local.StandIn(l.here, time.Second) && l.app.Move.WithApp })
	l.until("over there", func() bool { return l.app.Status == client.Connected })
}
