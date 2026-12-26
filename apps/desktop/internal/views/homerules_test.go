package views

import (
	"testing"

	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// The author, 2026-12-26: on Settings › Where it runs the folder and the GitHub sign-in stood on the
// card's very edge. They start where the card's other words do.
func TestHomeRulesOnTheTextEdge(t *testing.T) {
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		for _, w := range []int{1000, 1400} {
			app, _, tt := newTaskApp(t, lang)
			app.URL = "http://100.64.0.2:7777"
			app.ThisComputer = "MacBook"
			app.Pair = func(string, string) error { return nil }
			app.UseLocal = func() {}
			app.Receive(protocol.ServerFrame{T: "devices", Devices: []protocol.DeviceView{{
				ID: "local", Name: "Home Server", Computer: "home", Kind: "server", Home: true, State: protocol.DeviceAwake, Platform: "linux-x64",
				Folder: &protocol.DeviceFolder{Path: "/home/someone/ducter", Why: "default"},
			}}})
			app.openTab(TabRun)
			tt.SetDark(w == 1400)
			tt.SetSize(w, 900)
			tt.Frame()
			edge, ok := tt.Find(app.L.T("settings.home.elsewhere"))
			if !ok {
				t.Fatalf("no last row: %q", tt.Texts())
			}
			for _, s := range []string{"settings.folder.row", "devgh.row"} {
				r, ok := tt.Find(app.L.T(s))
				if d := r.X - (edge.X + app.T.S5); !ok || d < -1 || d > 1 {
					t.Errorf("%s at %v: %s starts at %v, the card's words at %v", lang, w, s, r.X, edge.X+app.T.S5)
				}
			}
			if w == 1000 {
				r, _ := tt.Find("~/ducter")
				tt.Move(r.X+4, r.Y+4)
				tt.Frame()
			}
			saidShot(t, tt, "home-rules-"+string(lang)+map[int]string{1000: "-hover", 1400: ""}[w])
		}
	}
}
