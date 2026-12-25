package views

// D1164: the card of a task that stopped three times without a report and is paused. Its Go says what
// it does, whole (never a bare 好). DUCTER_SHOTS=1 DUCTER_SHOTS_DIR=… writes the shots.
import (
	"fmt"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

func stalledApp(t *testing.T, lang i18n.Lang) (*App, string, string) {
	t.Helper()
	app, _ := iaApp(t, lang)
	app.LocaleFixed = true
	say := func(z, e string) string {
		if lang == i18n.ZH {
			return z
		}
		return e
	}
	now := time.Now().UTC()
	at := func(min int) string { return now.Add(time.Duration(min-20) * time.Minute).Format(time.RFC3339) }
	title := say("盯着 Mem 0.10.137 发版", "Watch the Mem 0.10.137 release")
	question := say(
		"「"+title+"」连着停了 3 次，都没说做完没有。\n\n它最后说的是：「CI 还在跑，linux-x64 那一项还没有结果，我等它完再看签名和发布说明。」\n\n换 Codex 接着做吗？",
		"“"+title+"” has stopped 3 times in a row without saying whether it's done.\n\nThe last thing it said: “CI is still running and linux-x64 has no result yet. I'll check the signing and the release notes once it's done.”\n\nHand it to Codex?")
	goes, holds := say("换 Codex 接着做", "Hand it to Codex"), say("先停着", "Leave it stopped")
	ask := say("盯着 Mem 0.10.137 发版，有问题告诉我", "Watch the Mem 0.10.137 release and tell me if something's wrong")
	app.Receive(protocol.ServerFrame{T: "events", Events: []protocol.LogEvent{
		protocol.NewEvent(1, at(0), "default", "channel", protocol.OriginUser, protocol.KindUserMsg, protocol.UserMsg{Text: ask}),
		protocol.NewEvent(2, at(1), "default", "channel", protocol.OriginSystem, protocol.KindTaskOpen, protocol.TaskOpen{TaskID: "t1", Title: title, Brief: ask, Place: protocol.Place{Kind: "none"}}),
		protocol.NewEvent(3, at(18), "default", "channel", protocol.OriginSystem, protocol.KindDecision, protocol.Decision{DecisionID: "d1", TaskID: "t1", Question: question, GoLabel: goes, HoldLabel: holds, DefaultOption: "hold", Reversible: true, Direct: true, Stalled: &protocol.StalledAsk{N: 3}}),
	}})
	needs := protocol.TaskTruth{State: protocol.TruthNeedsYou, Needs: "question", WaitsFor: question}
	app.Receive(protocol.ServerFrame{T: "on_hand", OnHand: &protocol.OnHand{
		Tasks:    []protocol.TaskCard{{TaskID: "t1", Title: title, Attention: protocol.NeedsYou, Residency: protocol.Parked, PendingDecisionID: "d1", Truth: &needs}},
		Truth:    &protocol.OnHandTruth{NeedsYou: []protocol.TruthItem{{TaskTruth: needs, TaskID: "t1"}}, AsOf: 3},
		OpenAsks: &protocol.OpenAsks{IDs: []string{"d1"}, AsOf: 3}, Waiters: []protocol.Waiter{},
	}})
	return app, goes, holds
}

func TestStalledCardLeft(t *testing.T) {
	for lang, want := range map[i18n.Lang]string{i18n.ZH: "你说：先停着", i18n.EN: "You said: Leave it stopped"} {
		app, _, _ := stalledApp(t, lang)
		app.Receive(protocol.ServerFrame{T: "events", Events: []protocol.LogEvent{protocol.NewEvent(4, time.Now().UTC().Format(time.RFC3339), "default", "channel", protocol.OriginUser, protocol.KindDecisionResolved, protocol.DecisionResolved{DecisionID: "d1", Option: "hold", By: "user"})}})
		tt := ui.NewTesterWith(app.View, 1000, 860, ui.TesterOptions{Preferences: ui.Preferences{ReduceMotion: true}})
		tt.Frame()
		tt.Frame()
		if !hasText(tt, want) {
			t.Errorf("%s: not %q: %q", lang, want, tt.Texts())
		}
	}
}

func TestStalledCard(t *testing.T) {
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		for _, w := range []int{1000, 1400} {
			for _, dark := range []bool{false, true} {
				for _, state := range []string{"conv", "task"} {
					app, goes, holds := stalledApp(t, lang)
					if state == "task" {
						app.OpenTask("t1")
					}
					tt := ui.NewTesterWith(app.View, w, 860, ui.TesterOptions{Preferences: ui.Preferences{ReduceMotion: true}})
					tt.SetScale(2)
					tt.SetDark(dark)
					tt.SetTitleBar(ui.TitleBar{Height: ChromeH, Left: 78})
					for range 4 {
						tt.Frame()
						tt.Advance(300 * time.Millisecond)
					}
					if !hasText(tt, goes) || !hasText(tt, holds) {
						t.Errorf("%s %s %d: the card's ways are not said whole: %q", state, lang, w, tt.Texts())
					}
					shotTester(t, tt, fmt.Sprintf("%s-mac-%d-%s-%s", state, w, lang, map[bool]string{true: "dark", false: "light"}[dark]))
				}
			}
		}
	}
}
