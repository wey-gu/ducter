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

func stalledApp(t *testing.T, lang i18n.Lang, auto bool) (*App, string, string) {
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
	what := say("连着停了 3 次，没说做完没有", "Stopped 3 times, never said if it's done")
	ask3 := what + say("。换 Codex 接着做吗？", ". Hand it to Codex?")
	said := say("它最后说的是：「CI 还在跑，linux-x64 那一项还没有结果，我等它完再看签名和发布说明。」", "The last thing it said: “CI is still running and linux-x64 has no result yet. I'll check the signing and the release notes once it's done.”")
	q := say("「"+title+"」"+ask3, "“"+title+"” stopped 3 times and never said if it's done. Hand it to Codex?")
	stalled := &protocol.StalledAsk{N: 3, What: what, Ask: ask3, Said: said}
	question := q + "\n\n" + said
	if auto {
		stalled.Leave = say("先停着只停这一轮，下一轮照常跑。", "Leaving it stopped ends this round only; the next one runs as usual.")
		question = q + "\n\n" + stalled.Leave + "\n\n" + said
	}
	goes, holds := say("换 Codex 接着做", "Hand it to Codex"), say("先停着", "Leave it stopped")
	ask := say("盯着 Mem 0.10.137 发版，有问题告诉我", "Watch the Mem 0.10.137 release and tell me if something's wrong")
	app.Receive(protocol.ServerFrame{T: "events", Events: []protocol.LogEvent{
		protocol.NewEvent(1, at(0), "default", "channel", protocol.OriginUser, protocol.KindUserMsg, protocol.UserMsg{Text: ask}),
		protocol.NewEvent(2, at(1), "default", "channel", protocol.OriginSystem, protocol.KindTaskOpen, protocol.TaskOpen{TaskID: "t1", Title: title, Brief: ask, Place: protocol.Place{Kind: "none"}}),
		protocol.NewEvent(3, at(18), "default", "channel", protocol.OriginSystem, protocol.KindDecision, protocol.Decision{DecisionID: "d1", TaskID: "t1", Question: question, GoLabel: goes, HoldLabel: holds, DefaultOption: "hold", Reversible: true, Direct: true, Stalled: stalled}),
	}})
	app.Receive(protocol.ServerFrame{T: "events", Events: []protocol.LogEvent{subjectChip(app, 4, protocol.SubjectWaiting)}})
	needs := protocol.TaskTruth{State: protocol.TruthNeedsYou, Needs: "question", WaitsFor: q}
	app.Receive(protocol.ServerFrame{T: "on_hand", OnHand: &protocol.OnHand{
		Tasks:    []protocol.TaskCard{{TaskID: "t1", Title: title, Attention: protocol.NeedsYou, Residency: protocol.Parked, PendingDecisionID: "d1", Truth: &needs}},
		Truth:    &protocol.OnHandTruth{NeedsYou: []protocol.TruthItem{{TaskTruth: needs, TaskID: "t1"}}, AsOf: 3},
		OpenAsks: &protocol.OpenAsks{IDs: []string{"d1"}, AsOf: 3}, Waiters: []protocol.Waiter{},
	}})
	return app, goes, holds
}

// subjectChip is the chip under the person's message, in one state.
func subjectChip(app *App, seq int64, state string) protocol.LogEvent {
	at := time.Now().UTC().Format(time.RFC3339)
	return protocol.NewEvent(seq, at, "default", "channel", protocol.OriginSystem, protocol.KindSubjectCard, protocol.SubjectCardBody{Card: protocol.SubjectCard{Key: "task:t1", MsgSeq: 1, Title: app.S.Task("t1").Title(), State: state, TaskID: "t1", At: at}})
}

// leaveStopped is the person's 先停着, and what core then says of the task.
func leaveStopped(app *App) {
	app.Receive(protocol.ServerFrame{T: "events", Events: []protocol.LogEvent{protocol.NewEvent(5, time.Now().UTC().Format(time.RFC3339), "default", "channel", protocol.OriginUser, protocol.KindDecisionResolved, protocol.DecisionResolved{DecisionID: "d1", Option: "hold", By: "user"}), subjectChip(app, 6, protocol.SubjectLeft)}})
	left := protocol.TaskTruth{State: protocol.TruthStopped, Left: true}
	app.Receive(protocol.ServerFrame{T: "on_hand", OnHand: &protocol.OnHand{
		Tasks:    []protocol.TaskCard{{TaskID: "t1", Title: app.S.Task("t1").Title(), Attention: protocol.Blocked, Residency: protocol.Parked, Truth: &left}},
		Truth:    &protocol.OnHandTruth{NeedsYou: []protocol.TruthItem{}, AsOf: 4},
		OpenAsks: &protocol.OpenAsks{IDs: []string{}, AsOf: 4}, Waiters: []protocol.Waiter{},
	}})
}

// D1164: once the person left it stopped, every place says that, once, quietly: nothing waits for
// them, no result is on its way, and no row says it stopped "without saying what it waits for".
func TestStalledCardLeft(t *testing.T) {
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		for _, state := range []string{"conv", "tasks", "task"} {
			for _, dark := range []bool{false, true} {
				app, _, _ := stalledApp(t, lang, false)
				leaveStopped(app)
				switch state {
				case "tasks":
					app.Route = RouteOnHand
				case "task":
					app.OpenTask("t1")
				}
				tt := ui.NewTesterWith(app.View, 1000, 860, ui.TesterOptions{Preferences: ui.Preferences{ReduceMotion: true}})
				tt.SetScale(2)
				tt.SetDark(dark)
				tt.SetTitleBar(ui.TitleBar{Height: ChromeH, Left: 78})
				for range 4 {
					tt.Frame()
					tt.Advance(300 * time.Millisecond)
				}
				if state == "conv" && !hasText(tt, map[i18n.Lang]string{i18n.ZH: "你说：先停着", i18n.EN: "You said: Leave it stopped"}[lang]) {
					t.Errorf("%s: what they said isn't there: %q", lang, tt.Texts())
				}
				if !hasText(tt, app.L.T("subject.left")) {
					t.Errorf("%s %s: not said that they left it stopped: %q", state, lang, tt.Texts())
				}
				if state == "tasks" && (!hasText(tt, app.L.T("onhand.quiet.go")) || !hasText(tt, app.L.T("onhand.quiet.drop"))) {
					t.Errorf("%s: nothing on its row takes it up again: %q", lang, tt.Texts())
				}
				for _, not := range []string{app.L.T("onhand.wait.unsaid"), app.L.T("onhand.state.blocked"), app.L.T("onhand.state.needs_you"), app.L.T("subject.waiting")} {
					if hasText(tt, not) {
						t.Errorf("%s %s still says %q: %q", state, lang, not, tt.Texts())
					}
				}
				shotTester(t, tt, fmt.Sprintf("held-%s-mac-1000-%s-%s", state, lang, map[bool]string{true: "dark", false: "light"}[dark]))
			}
		}
	}
}

func TestStalledCard(t *testing.T) {
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		for _, w := range []int{1000, 1400} {
			for _, dark := range []bool{false, true} {
				for _, state := range []string{"conv", "task", "auto"} {
					app, goes, holds := stalledApp(t, lang, state == "auto")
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
					if state != "task" && !hasText(tt, stalledSaidLine(lang)) {
						t.Errorf("%s %s: its last words are not under the question", state, lang)
					}
					if state == "task" && hasText(tt, stalledSaidLine(lang)) {
						t.Errorf("%s: its own page quotes what stands right above the card", lang)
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

func stalledSaidLine(lang i18n.Lang) string {
	if lang == i18n.ZH {
		return "它最后说的是："
	}
	return "The last thing it said:"
}
