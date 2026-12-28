package views

import (
	"testing"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// A Ducter in its container image (design/box.md) updates with a new image: About says so once, with
// the line to run, and offers no 更新 for it.
func TestImageUpdateSaysTheLine(t *testing.T) {
	for _, lg := range []i18n.Lang{i18n.ZH, i18n.EN} {
		app, sent := iaApp(t, lg)
		app.Receive(protocol.ServerFrame{T: "devices",
			Devices: []protocol.DeviceView{{ID: "local", Name: "NAS", Kind: "server", Home: true, State: protocol.DeviceAwake, Version: "0.1.330",
				Update: &protocol.DeviceUpdate{Current: "0.1.330", Latest: "0.1.331", Available: true, How: "image"}}},
			UpdateAll: &protocol.UpdateAllView{NotNow: []protocol.UpdateAllNotNow{{Device: "local", DeviceName: "NAS", Why: "image", Items: 1}}}})
		app.Receive(protocol.ServerFrame{T: "settings", Settings: &protocol.Settings{}})
		app.openTab(TabAbout)
		tt := ui.NewTesterWith(app.View, 1280, 1800, ui.TesterOptions{Preferences: ui.Preferences{ReduceMotion: true}})
		tt.Frame()
		for _, w := range []string{updateLineImage, app.L.T("devup.available", "0.1.331"), keepClauses(app.L.T("devup.how.image.one", "NAS"))} {
			if !hasText(tt, w) {
				t.Errorf("%s: no %q in %q", lg, w, tt.Texts())
			}
		}
		if hasText(tt, app.L.T("say.about.ok")) {
			t.Errorf("%s: says it is up to date with a new version out", lg)
		}
		if hasText(tt, app.L.T("upall.notnow.other", "NAS")) {
			t.Errorf("%s: said a second time", lg)
		}
		n := len(*sent)
		if err := tt.Click(app.L.T("devup.button")); err == nil && len(*sent) > n {
			t.Errorf("%s: an Update button that can't work sent %#v", lg, (*sent)[len(*sent)-1])
		}
	}
}
