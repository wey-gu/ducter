package views

// D838 (#437): 在对话里找 / Find in the conversation on the Mac: ⌘F opens it in the conversation
// (not Find anything), a hit pages back to its message, its partner switch comes first, and the
// ⌘K palette carries the top three.

import (
	"fmt"
	"image/png"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/client"
	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

func cfEvents() []protocol.LogEvent {
	var out []protocol.LogEvent
	for i := 1; i <= 40; i++ {
		origin, kind := protocol.OriginUser, protocol.KindUserMsg
		body := any(protocol.UserMsg{Text: fmt.Sprintf("greenhouse 第 %d 条：把报价发给王磊", i)})
		if i%2 == 0 {
			origin, kind = protocol.OriginPartner, protocol.KindAIMsg
			body = protocol.AIMsg{Text: fmt.Sprintf("greenhouse 第 %d 条已经发了", i)}
		}
		out = append(out, protocol.NewEvent(int64(i), time.Now().Add(-time.Duration(50-i)*time.Minute).UTC().Format(time.RFC3339Nano), "default", "channel", origin, kind, body))
	}
	return out
}

func cfHits() []protocol.ConvFindHit {
	return []protocol.ConvFindHit{
		{Seq: 40, TS: time.Now().Add(-time.Minute).UTC().Format(time.RFC3339Nano), Partner: "default", Who: "partner", Snippet: "greenhouse 第 40 条已经发了", Marks: [][2]int{{0, 10}}},
		{Seq: 39, TS: time.Now().Add(-2 * time.Minute).UTC().Format(time.RFC3339Nano), Partner: "default", Who: "you", Snippet: "把 greenhouse 的报价发给王磊", Marks: [][2]int{{3, 13}}},
	}
}

func TestConvFindOpensFromCmdF(t *testing.T) {
	app, _ := iaApp(t, i18n.ZH)
	app.Route = RouteConversation
	app.FindAsked()
	if !app.cf.open || app.oh.sw {
		t.Fatalf("⌘F in the conversation opened find=%v palette=%v", app.cf.open, app.oh.sw)
	}
	tt := ui.NewTesterWith(app.View, 1000, 760, ui.TesterOptions{Preferences: ui.Preferences{ReduceMotion: true}})
	tt.SetTitleBar(ui.TitleBar{Height: ChromeH, Left: 78})
	tt.Frame()
	tt.Frame()
	if !hasText(tt, app.L.T("convfind.label")) || !hasText(tt, app.L.T("convfind.field")) {
		t.Fatalf("the find sheet isn't drawn: %q", tt.Texts())
	}
	// Outside the conversation it is still Find anything.
	app.cf.open = false
	app.Route = RouteOnHand
	tt.Frame() // the sheet gone: no layer is on top
	app.FindAsked()
	if !app.oh.sw {
		t.Fatal("⌘F outside the conversation didn't open Find anything")
	}
}

func TestConvFindAnswersAndPages(t *testing.T) {
	app, sent := iaApp(t, i18n.ZH)
	app.Status = client.Connected
	all := cfEvents()
	window := all[len(all)-10:]
	app.Receive(protocol.ServerFrame{T: "events", Events: window})
	tt := ui.NewTesterWith(app.View, 1000, 760, ui.TesterOptions{Preferences: ui.Preferences{ReduceMotion: true}})
	tt.SetTitleBar(ui.TitleBar{Height: ChromeH, Left: 78})
	tt.Frame()

	app.cf = convFindState{open: true, q: "greenhouse", typed: "greenhouse", sent: "greenhouse", wantID: "cf1", hits: cfHits(), loading: false}
	tt.Frame()
	if !hasText(tt, "第 40 条已经发了") {
		t.Fatalf("the hit's line isn't drawn: %q", tt.Texts())
	}

	// D1326: two letters no index knows: it says how far back it looked, under what it found and with nothing found.
	for _, hits := range [][]protocol.ConvFindHit{cfHits(), nil} {
		app.Receive(protocol.ServerFrame{T: "conv_find_result", ConvFind: &protocol.ConvFindFrame{ID: "cf1", Q: "greenhouse", Hits: hits, BackTo: "2026-11-03T08:00:00Z"}})
		tt.Frame()
		if !hasText(tt, "更早的没有看") {
			t.Fatalf("with %d found, it doesn't say how far back it looked: %q", len(hits), tt.Texts())
		}
	}
	app.cf.backTo, app.cf.hits = "", cfHits()

	// The reply imprint's old message is not on this screen: page back until it is.
	app.OpenAtSeq(5, "default")
	tt.Frame()
	before, asked := olderAsked(sent)
	if !asked || before != window[0].Seq {
		t.Fatalf("open at seq asked before %d (asked %v), want %d", before, asked, window[0].Seq)
	}
	app.Receive(olderAnswer(all, before, 300))
	tt.Frame()
	tt.Frame()
	if app.openAt != nil || app.rp.found.seq != 5 {
		t.Fatalf("open at seq 5: openAt %+v, found %d", app.openAt, app.rp.found.seq)
	}
	if !hasText(tt, "greenhouse 第 5 条：把报价发给王磊") {
		t.Fatalf("the landed message isn't in view: %q", tt.Texts())
	}
}

func TestConvFindAnotherPartnerSwitchesFirst(t *testing.T) {
	app, _ := iaApp(t, i18n.ZH)
	app.Receive(protocol.ServerFrame{T: "partners", Partners: []protocol.PartnerInfo{
		{ID: "default", Name: "Ducter", Look: "sand"},
		{ID: "mira", Name: "小玛", Look: "sage"},
	}, Shown: "default"})
	app.OpenAtSeq(12, "mira")
	if app.shownPartnerID() != "mira" {
		t.Fatalf("the hit's partner wasn't switched to first: %s", app.shownPartnerID())
	}
	if app.openAt == nil || app.openAt.seq != 12 || app.openAt.partner != "mira" {
		t.Fatalf("open at seq didn't keep its target: %+v", app.openAt)
	}
}

func TestConvFindInPalette(t *testing.T) {
	app, _ := iaApp(t, i18n.ZH)
	app.oh.swQuery, app.oh.sw = "greenhouse", true
	app.pal.sent, app.pal.wantID = "greenhouse", "pal1"
	app.S.Past.PaletteConv = &protocol.ConvFindFrame{ID: "pal1", Q: "greenhouse", Hits: cfHits(), More: true}
	rows := app.palRows("greenhouse")
	var conv []palRow
	for _, r := range rows {
		if r.kind == palConv {
			conv = append(conv, r)
		}
	}
	if len(conv) != 2 || conv[0].conv.Seq != 40 {
		t.Fatalf("the palette's conversation group: %+v", conv)
	}
	if got := app.palHeadKey("conv"); got != "pal.g.conv" {
		t.Errorf("the group is named %q", got)
	}
}

// palHeadKey is the key palHead names a group by (kept beside it for the test).
func (a *App) palHeadKey(group string) string {
	return map[string]string{"recent": "pal.g.recent", "onhand": "pal.g.onhand", "conv": "pal.g.conv", "earlier": "pal.g.earlier", "made": "pal.g.made", "own": "pal.g.own", "go": "pal.g.go", "set": "setfind.g"}[group]
}

func TestConvFindShots(t *testing.T) {
	if os.Getenv("DUCTER_CONVFIND_SHOTS") == "" {
		t.Skip("DUCTER_CONVFIND_SHOTS=1 to write the shots")
	}
	dir := shotsDir(t)
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		for _, w := range []int{1000, 1400} {
			for _, dark := range []bool{false, true} {
				paper := map[bool]string{true: "dark", false: "light"}[dark]
				base := func() (*App, *ui.Tester) {
					app, _ := iaApp(t, lang)
					app.LocaleFixed, app.L = true, i18n.New(lang)
					app.Status = client.Connected
					app.Receive(protocol.ServerFrame{T: "events", Events: cfEvents()})
					app.Receive(protocol.ServerFrame{T: "partners", Partners: []protocol.PartnerInfo{
						{ID: "default", Name: "Ducter", Look: "sand"},
						{ID: "mira", Name: "小雅", Look: "sage"},
					}, Shown: "default"})
					tt := ui.NewTesterWith(app.View, w, 860, ui.TesterOptions{Preferences: ui.Preferences{ReduceMotion: true}})
					tt.SetTitleBar(ui.TitleBar{Height: ChromeH, Left: 78})
					tt.SetDark(dark)
					tt.SetScale(2)
					return app, tt
				}
				shot := func(name string, app *App, tt *ui.Tester) {
					t.Helper()
					for range 3 {
						tt.Frame()
						tt.Advance(120 * time.Millisecond)
					}
					f, err := os.Create(filepath.Join(dir, fmt.Sprintf("mac-%d-%s-%s-%s.png", w, lang, paper, name)))
					if err != nil {
						t.Fatal(err)
					}
					if err := png.Encode(f, tt.Image()); err != nil {
						f.Close()
						t.Fatal(err)
					}
					f.Close()
				}

				// The field, empty.
				app, tt := base()
				app.cf = convFindState{open: true, focus: true}
				shot("find-empty", app, tt)

				// Results, and All partners on.
				app, tt = base()
				app.cf = convFindState{open: true, q: "greenhouse", typed: "greenhouse", sent: "greenhouse", wantID: "cfS", hits: cfHits(), loading: false, all: w == 1400}
				shot("find-results", app, tt)

				// Nothing found, one calm line.
				app, tt = base()
				app.cf = convFindState{open: true, q: "zzzz", typed: "zzzz", sent: "zzzz", wantID: "cfN", loading: false}
				shot("find-none", app, tt)

				// D1326: a word no index knows: how far back it looked, with nothing found and after a few.
				for name, hits := range map[string][]protocol.ConvFindHit{"find-back": nil, "find-backhits": cfHits()} {
					app, tt = base()
					app.cf = convFindState{open: true, q: "qz", typed: "qz", sent: "qz", wantID: "cfB", hits: hits, backTo: "2026-11-03T08:00:00Z"}
					shot(name, app, tt)
				}

				// A landed message: the find is gone, the message in view with its found tint.
				app, tt = base()
				app.cf = convFindState{open: false}
				app.list.ScrollTo(30, ui.Center)
				app.rp.found.seq, app.rp.found.findID, app.rp.found.at = 5, "", app.Now()
				shot("find-landed", app, tt)

				// The ⌘K palette's 对话里 / In the conversation group.
				app, tt = base()
				app.oh.swQuery, app.oh.sw = "greenhouse", true
				app.pal.sent, app.pal.wantID = "greenhouse", "palS"
				app.S.Past.PaletteConv = &protocol.ConvFindFrame{ID: "palS", Q: "greenhouse", Hits: cfHits(), More: true}
				shot("palette-conv", app, tt)
			}
		}
	}
}
