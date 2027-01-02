package views

import (
	"os"
	"strings"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// D1311: a batch is one row in Done for you; See each one opens what came of each, by its title.
func TestDidListOpensToItsEntries(t *testing.T) {
	dir := os.Getenv("DUCTER_BATCH_SHOTS")
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		app, _ := pastApp(t, lang)
		l := &protocol.DidList{N: 12, Where: pastWord(lang, "读书清单", "Reading list")}
		for i, x := range batchCame(12, map[int]string{3: "failed"}, 12) {
			l.Items = append(l.Items, protocol.DidListItem{Title: batchBooks[lang][i][0], ItemCame: x})
		}
		it := protocol.DidItem{ID: "b1", Kind: "changed", At: didAt(0, 9, 40), Line: pastWord(lang, "往「读书清单」里加 12 条，写好了 11 条", "11 of 12 entries written to “Reading list”"), List: l}
		app.OpenDid()
		app.did.focusField = false
		app.Receive(didResult([]protocol.DidItem{it}, []protocol.DidItem{it}, ""))
		tt := ui.NewTesterWith(app.View, 1000, 820, ui.TesterOptions{Preferences: ui.Preferences{ReduceMotion: true}})
		tt.SetTitleBar(ui.TitleBar{Height: ChromeH, Left: 78})
		look := func() string {
			for range 4 {
				tt.Frame()
				tt.Advance(200 * time.Millisecond)
			}
			return strings.Join(tt.Texts(), " | ")
		}
		title := autospace(batchBooks[lang][9][0])
		if all := look(); strings.Contains(all, title) || !strings.Contains(all, app.L.T("did.each")) {
			t.Fatalf("%s: the row isn't one row: %q", lang, all)
		}
		app.open = map[string]bool{"did-list:b1": true}
		all := look()
		for _, want := range []string{title, app.L.T("wl.went", 11), app.L.T("wl.refused", 1), app.L.T("did.each.less")} {
			if !strings.Contains(all, want) {
				t.Errorf("%s: no %q in %q", lang, want, all)
			}
		}
		if dir != "" {
			for _, mode := range []string{"light", "dark"} {
				app.Local.SetAppearance(mode)
				tt.SetScale(2)
				look()
				d596Write(t, dir, "mac-did-1000-"+string(lang)+"-"+mode, tt.Image())
				tt.SetScale(1)
			}
		}
	}
}
