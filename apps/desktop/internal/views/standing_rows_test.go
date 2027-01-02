package views

import (
	"fmt"
	"image"
	"os"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// D1282: 不用问我的 / Without asking shows every saying as its own row: what, where, the words it rests on. An Auto's
// own files have their words too, and one step said twice for two owners is two rows, each with its own words.
//
//	DUCTER_D1282_SHOTS=$PWD/../../.shots/earned-go go test ./internal/views -run TestD1282
func TestD1282EachSayingItsOwnRow(t *testing.T) {
	dir := os.Getenv("DUCTER_D1282_SHOTS")
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		L := i18n.New(lang)
		w := func(zh, en string) string { return pastWord(lang, zh, en) }
		var two d322Case
		for _, k := range d322Cases() {
			if k.name == "two-agents" {
				two = k
			}
		}
		app, _ := d322App(t, lang, two)
		for _, width := range []int{1000, 1400} {
			tt := ui.NewTesterWith(app.View, width, 4200, ui.TesterOptions{Preferences: ui.Preferences{ReduceMotion: true}})
			frames := func() {
				for i := 0; i < 3; i++ {
					tt.Frame()
					tt.Advance(200 * time.Millisecond)
				}
			}
			app.Receive(protocol.ServerFrame{T: "rules", StandingList: []protocol.StandingView{
				{ID: "st_a", Action: "auto_write", Orgs: []string{"acme"}, Text: w("每日研究的说明以后直接写回仓库，不用问我", "Write the daily research notes back to the repo, no need to ask"), CreatedAt: "2026-12-20T07:21:00Z"},
				{ID: "st_b", Action: "pr_comment", Orgs: []string{"acme"}, Text: w("acme 的 PR 有人问就直接回", "Just answer questions on the acme pull requests"), CreatedAt: "2026-12-21T07:21:00Z"},
				{ID: "st_c", Action: "pr_comment", Orgs: []string{"lin-labs"}, Text: w("lin-labs 那边的也直接回吧", "Answer the lin-labs ones too"), CreatedAt: "2026-12-22T07:21:00Z"},
			}})
			frames()
			if !hasText(tt, L.T("standing.title")) {
				if err := tt.Click(L.T("partner.trust.title")); err != nil {
					t.Fatalf("%s: %v", lang, err)
				}
				frames()
			}
			for _, want := range []string{L.T("standing.auto_write"), L.T("standing.where.owners", "acme"), L.T("standing.where.owners", "lin-labs"), L.T("standing.said", w("acme 的 PR 有人问就直接回", "Just answer questions on the acme pull requests")), L.T("standing.said", w("lin-labs 那边的也直接回吧", "Answer the lin-labs ones too"))} {
				if !hasText(tt, want) {
					t.Fatalf("%s at %d: no %q in %q", lang, width, want, tt.Texts())
				}
			}
			if dir == "" {
				continue
			}
			_ = os.MkdirAll(dir, 0o755)
			for _, mode := range []string{"light", "dark"} {
				app.Local.SetAppearance(mode)
				tt.SetScale(2)
				frames()
				r, ok := tt.Find(L.T("standing.title"))
				if !ok {
					t.Fatalf("%s: the title isn't drawn", lang)
				}
				sub := tt.Image().SubImage(image.Rect(0, int((r.Y-60)*2), width*2, int((r.Y+330)*2)))
				d596Write(t, dir, fmt.Sprintf("mac-%d-%s-%s", width, lang, mode), sub)
				tt.SetScale(1)
			}
			app.Local.SetAppearance("system")
		}
	}
}
