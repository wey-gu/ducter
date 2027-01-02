package views

import (
	"testing"

	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// D1311: the menu bar has a write's Go only where its question is all there is to it; a list's never.
func TestTrayWriteOpensWindow(t *testing.T) {
	for _, l := range []i18n.Lang{i18n.EN, i18n.ZH} {
		for _, c := range []struct {
			name, question string
			write          protocol.WriteAsk
			inWindow       bool
		}{
			{"list", "12 entries:\n\n1. A\n\nAdd these?", protocol.WriteAsk{Ask: "Add these?", List: &protocol.WriteList{N: 12, Items: []protocol.WriteListItem{{Title: "A"}}}}, true},
			{"one with words", "Add a note?\n\nmilk", protocol.WriteAsk{Ask: "Add a note?", Goes: &protocol.GoesOut{Text: "milk"}}, true},
			{"its question only", "Add a note: milk?", protocol.WriteAsk{Ask: "Add a note: milk?", Goes: &protocol.GoesOut{}}, false},
		} {
			app, _ := iaApp(t, l)
			app.Receive(protocol.ServerFrame{T: "events", Events: []protocol.LogEvent{protocol.NewEvent(1, "2026-11-17T09:00:00Z", "default", "channel", protocol.OriginPartner, protocol.KindDecision,
				protocol.Decision{DecisionID: "d1", Question: c.question, GoLabel: "Add it", DefaultOption: "hold", Write: &c.write})}})
			ds := app.Tray(6).Decisions
			if len(ds) != 1 || ds[0].InWindow != c.inWindow || ds[0].Question != c.write.Ask {
				t.Fatalf("%s: %+v", c.name, ds)
			}
			if want := map[bool]string{true: app.L.T("tray.read")}[c.inWindow]; ds[0].Open != want {
				t.Errorf("%s says %q, want %q", c.name, ds[0].Open, want)
			}
		}
	}
}
