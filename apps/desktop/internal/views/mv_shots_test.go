package views

import (
	"os"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
)

// TestMoveShots draws every state of a move for review (DUCTER_SHOTS_DIR; MOVE_SHOT narrows it by name).
func TestMoveShots(t *testing.T) {
	if os.Getenv("DUCTER_SHOTS_DIR") == "" {
		t.Skip("DUCTER_SHOTS_DIR is not set")
	}
	dir := shotsDir(t)
	names := []string{}
	for n := range moveScenes {
		if strings.Contains(n, os.Getenv("MOVE_SHOT")) {
			names = append(names, n)
		}
	}
	sort.Strings(names)
	for _, v := range []struct {
		lang i18n.Lang
		dark bool
		w, h int
	}{{i18n.ZH, false, 1150, 760}, {i18n.EN, true, 1150, 760}, {i18n.ZH, false, 1000, 700}, {i18n.EN, true, 1000, 700}} {
		for _, n := range names {
			h, d, now := moveApp(t, v.lang)
			h.tt.SetScale(2)
			h.tt.SetSize(v.w, v.h)
			h.tt.SetDark(v.dark)
			h.tt.SetTitleBar(ui.TitleBar{Height: ChromeH, Left: 78})
			moveScenes[n](h.app, d, now)
			for range 4 {
				h.tt.Advance(400 * time.Millisecond)
				h.tt.Frame()
			}
			tone := "light"
			if v.dark {
				tone = "dark"
			}
			d596Write(t, dir, strings.Join([]string{"mac", n, string(v.lang), tone, itoa(int64(v.w))}, "-"), h.tt.Image())
		}
	}
}

// TestMoveFrames draws the ways from one state to the next, 60 ms apart.
func TestMoveFrames(t *testing.T) {
	if os.Getenv("DUCTER_SHOTS_DIR") == "" {
		t.Skip("DUCTER_SHOTS_DIR is not set")
	}
	dir := shotsDir(t)
	for _, w := range [][2]string{{"set-letter", "set-address"}, {"choose", "waiting"}, {"old-checking", "letting-go"}, {"sending", "held"}, {"waiting", "connected"}, {"connected", "receiving"}, {"receiving", "checking"}, {"checking", "received"}, {"received", "starting"}} {
		h, d, now := moveApp(t, i18n.ZH)
		h.tt = ui.NewTesterWith(h.app.View, 1150, 760, ui.TesterOptions{})
		h.tt.SetTitleBar(ui.TitleBar{Height: ChromeH, Left: 78})
		moveScenes[w[0]](h.app, d, now)
		for range 4 {
			h.tt.Advance(400 * time.Millisecond)
			h.tt.Frame()
		}
		if w[0] == "choose" {
			h.app.setup.phase = setupIdle
		}
		if w[1] == "set-address" {
			h.app.mv.sub, h.app.mv.subDir = "address", 1
		} else {
			moveScenes[w[1]](h.app, d, now)
		}
		for i := range 6 {
			h.tt.Frame()
			d596Write(t, dir, "frames-"+w[0]+"-"+w[1]+"-"+itoa(int64(i)), h.tt.Image())
			h.tt.Advance(60 * time.Millisecond)
		}
	}
}
