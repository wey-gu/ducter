package views

// D1165: a home and two other computers with accounts of their own, on the
// Mac, against apps/web/demo-two-computers.ts (a new demo per language: the
// taps change it):
//
//	DUCTER_PORT=7571 DEMO_LANG=zh DEMO_COMPACT_MS=600000 bun apps/web/demo-two-computers.ts
//	DUCTER_SHELL_URL=ws://127.0.0.1:7571/ws DUCTER_SHELL_LANG=zh DUCTER_SHOTS_DIR=<.shots/two-gaps/mac> \
//	  go test ./internal/views -run TwoComputersShots -count=1
import (
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
)

func TestTwoComputersShots(t *testing.T) {
	url := os.Getenv("DUCTER_SHELL_URL")
	if url == "" {
		t.Skip("DUCTER_SHELL_URL not set")
	}
	lang := i18n.ZH
	if os.Getenv("DUCTER_SHELL_LANG") == "en" {
		lang = i18n.EN
	}
	h := dial(t, url, lang)
	h.until("welcome", func() bool { return h.app.S.Welcomed && h.app.S.OnHand != nil && len(h.app.S.OnHand.Tasks) >= 6 })
	h.app.LocaleFixed, h.app.L = true, i18n.New(lang)
	h.tt.SetTitleBar(ui.TitleBar{Height: ChromeH, Left: 78})
	h.tt.SetPreferences(ui.Preferences{ReduceMotion: true})
	settle := func() {
		for i := 0; i < 8; i++ {
			start := time.Now()
			h.until("frames", func() bool { return time.Since(start) > 60*time.Millisecond })
			h.tt.Advance(120 * time.Millisecond)
		}
	}
	snap := func(name string) {
		settle()
		for _, w := range []int{1000, 1400} {
			for _, dark := range []bool{false, true} {
				h.tt.SetSize(w, 860)
				h.tt.SetDark(dark)
				h.tt.Frame()
				h.tt.Frame()
				writeShot(t, h.tt, fmt.Sprintf("%s-%d-%s%s", name, w, lang, map[bool]string{true: "-dark"}[dark]))
			}
		}
		h.tt.SetDark(false)
	}
	tap := func(what string) {
		if err := h.tt.Click(what); err != nil {
			t.Errorf("%s: %v", what, err)
		}
		settle()
	}
	ring := func(share string) { tap(h.app.L.T("ctx.ring", share)) }
	L := h.app.L

	h.app.Route = RouteOnHand
	snap("limits-list")
	h.app.OpenTask("t_home")
	settle()
	ring("44%")
	snap("limits-home")
	ctxUI.open = false
	h.app.OpenTask("t_mini")
	settle()
	ring("76%")
	snap("limits-mini")
	tap(L.T("ctx.compact"))
	snap("compact-asked")
	ctxUI.open = false
	h.app.focusComposer = true
	settle()
	h.tt.Type("/")
	snap("slash")
	h.tt.Key(0, ui.KeyEscape)
	h.app.taskDrafts["t_mini"] = ""
	h.app.OpenTask("t_old")
	settle()
	ring("75%")
	tap(L.T("ctx.compact"))
	snap("compact-refused")
	ctxUI.open = false
	snap("compact-refused-chat")
	h.app.OpenTask("t_end")
	snap("closing")
	h.app.OpenTask("t_pr")
	settle()
	tap(L.T("result.pr"))
	snap("silent")
}
