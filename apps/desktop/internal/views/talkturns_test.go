package views

// D1167: the conversation has two sides and no captions. What the person typed is a message of
// theirs, whole, whichever box they typed it in; what they tapped is a short turn of theirs; what
// they didn't say is never on their side.
import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// The shape of the author's screen (2026-12-26), with invented words of the same lengths.
const (
	ttReplyZH = "把《长文写作的苦涩教训》第二篇也找出来一起放进去，作者这周刚发的。另外我发现最近那个读书工具新出的「想法」功能挺不错，希望你也介绍一下它是怎么做的，和我们现在的做法比一比。最后一段别写成总结，留一个问题给大家讨论。"
	ttReplyEN = "Find part two of the long-form essay as well and put it in; the author posted it this week. I also like the new Thoughts feature in that reading tool, so please say how it works and how it compares with ours. Don't end on a summary: leave one question for people to discuss."
)

func ttApp(t *testing.T, lang i18n.Lang) *App {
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
	at := func(min int) string { return now.Add(time.Duration(min-12) * time.Minute).Format(time.RFC3339) }
	title := say("整理并发出 12 月 14–20 日读书周报", "Write and post the Dec 14–20 reading digest")
	ev := func(seq int64, min int, stream string, origin protocol.Origin, kind string, body any) protocol.LogEvent {
		return protocol.NewEvent(seq, at(min), "default", stream, origin, kind, body)
	}
	open := func(seq int64, min int, id, task, q, goLabel string) protocol.LogEvent {
		return ev(seq, min, "channel", protocol.OriginSystem, protocol.KindDecision, protocol.Decision{DecisionID: id, TaskID: task, Question: q, GoLabel: goLabel, DefaultOption: "hold"})
	}
	done := func(seq int64, min int, id, opt, text, by string) protocol.LogEvent {
		return ev(seq, min, "channel", protocol.OriginUser, protocol.KindDecisionResolved, protocol.DecisionResolved{DecisionID: id, Option: opt, Text: text, By: by})
	}
	evs := []protocol.LogEvent{
		ev(1, 0, "channel", protocol.OriginUser, protocol.KindUserMsg, protocol.UserMsg{Text: say("你可以每两天把我们收集的读书笔记整理一下，发到群里吗？让大家都知道最近有哪些值得读的内容。发的时候注意一下排版。\n\n今天先把上周一整周的内容发给大家，顺便预告一下之后大概每两天会同步一次。", "Could you put our reading notes together every two days and post them to the group, so everyone knows what is worth reading? Mind the formatting.\n\nStart today with all of last week, and say there will be one about every two days from now on.")}),
		ev(2, 0, "default", protocol.OriginSystem, protocol.KindTaskOpen, protocol.TaskOpen{TaskID: "t1", Title: title, Brief: "b", Place: protocol.Place{Kind: "none"}}),
		ev(3, 0, "channel", protocol.OriginPartner, protocol.KindAIMsg, protocol.AIMsg{Text: say("我先核对上周（12 月 14–20 日）的笔记，整理成适合群里读的周报，安排好之后每两天有精选才发的同步，再告诉你。", "I'll check last week's notes (Dec 14–20) first, turn them into a digest that reads well in the group, set up the one every two days, then tell you."), ReplyTo: 1, AboutTask: "t1"}),
		ev(4, 0, "channel", protocol.OriginPartner, protocol.KindMemoryNoted, protocol.MemoryNoted{Title: say("读书群隔日精选", "Reading group, every two days"), ReplyTo: 1}),
		ev(5, 0, "channel", protocol.OriginSystem, protocol.KindSubjectCard, protocol.SubjectCardBody{Card: protocol.SubjectCard{Key: "task:t1", MsgSeq: 1, Title: title, State: protocol.SubjectWorking, TaskID: "t1", At: at(0)}}),
		open(6, 1, "d1", "", say("开始 Auto「读书群｜每两天的精选」？", "Start the Auto “Reading group, every two days”?"), say("开始", "Start")),
		done(7, 1, "d1", "go", "", "user"),
		ev(8, 1, "channel", protocol.OriginPartner, protocol.KindAIMsg, protocol.AIMsg{Text: say("已开启，12 月 28 日起每两天精选一次，有值得读的才发。", "It's on: every two days from Dec 28, and only when something is worth reading.")}),
		open(9, 2, "d2", "", say("要不要把上周没读完的 6 篇也列进来？", "Add the 6 you didn't finish last week too?"), say("列进来", "Add them")),
		done(10, 2, "d2", "hold", "", "user"),
		open(11, 3, "d3", "", say("旧的周报草稿要不要归档？", "Archive the old digest drafts?"), say("归档", "Archive them")),
		done(12, 5, "d3", "go", "", "default"),
		open(13, 6, "d4", "t1", say("首期补充了从公开原文核实的事实，有两份笔记没能打开全文。确认把 12 月 14–20 日周报发到读书群吗？", "The first issue has facts checked against the public originals; two notes wouldn't open in full. Post the Dec 14–20 digest to the reading group?"), say("发出去", "Post it")),
		done(14, 7, "d4", "reply", say(ttReplyZH, ttReplyEN), "user"),
	}
	app.Receive(protocol.ServerFrame{T: "events", Events: evs})
	working := protocol.TaskTruth{State: protocol.TruthWorking}
	app.Receive(protocol.ServerFrame{T: "on_hand", OnHand: &protocol.OnHand{
		Tasks:    []protocol.TaskCard{{TaskID: "t1", Title: title, Attention: protocol.Working, Residency: protocol.Parked, Truth: &working}},
		Truth:    &protocol.OnHandTruth{Working: []protocol.TruthItem{{TaskTruth: working, TaskID: "t1"}}, AsOf: 14},
		OpenAsks: &protocol.OpenAsks{IDs: []string{}, AsOf: 14}, Waiters: []protocol.Waiter{}}})
	return app
}

func TestTalkTurnsShots(t *testing.T) {
	dir := os.Getenv("DUCTER_TALK_SHOTS")
	if dir == "" {
		t.Skip("DUCTER_TALK_SHOTS")
	}
	_ = os.MkdirAll(dir, 0o755)
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		for _, dark := range []bool{false, true} {
			for _, w := range []int{1000, 1150} {
				app := ttApp(t, lang)
				name := string(lang) + map[bool]string{false: "-light", true: "-dark"}[dark] + map[int]string{1000: "-1000", 1150: "-1150"}[w]
				tt := ui.NewTesterWith(app.View, w, 1240, ui.TesterOptions{Preferences: ui.Preferences{ReduceMotion: true}})
				tt.SetScale(2)
				tt.SetDark(dark)
				for range 3 {
					tt.Frame()
					tt.Advance(time.Second)
				}
				tt.Frame()
				writePNG(t, filepath.Join(dir, name+".png"), tt.Image())
			}
		}
	}
}

func TestAnswersAreTurns(t *testing.T) {
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		app := ttApp(t, lang)
		tt := ui.NewTesterWith(app.View, 1150, 1240, ui.TesterOptions{Preferences: ui.Preferences{ReduceMotion: true}})
		tt.Frame()
		tt.Frame()
		right := func(words string) bool {
			b, ok := tt.Find(words)
			if !ok {
				t.Fatalf("%s: %q isn't on screen: %q", lang, words, tt.Texts())
			}
			return b.X > 330 // the partner's side starts at 195
		}
		typed := map[i18n.Lang]string{i18n.ZH: ttReplyZH, i18n.EN: ttReplyEN}[lang]
		if !right(typed) { // whole: Find matches the element's full words
			t.Errorf("%s: a typed answer isn't on the person's side", lang)
		}
		if b, _ := tt.Find(typed); b.H < 4*app.T.Bubble*1.5 {
			t.Errorf("%s: a typed answer is cut: %.0f tall", lang, b.H)
		}
		if !right(app.goLabel(app.S.Decisions["d1"])) || !right(app.L.T("decision.hold")) {
			t.Errorf("%s: a tapped answer isn't on the person's side", lang)
		}
		if right(app.L.T("decision.resolved.default")) {
			t.Errorf("%s: a default that went stands on the person's side", lang)
		}
		for _, s := range tt.Texts() {
			if strings.HasPrefix(s, "你说") || strings.HasPrefix(s, "You said") {
				t.Errorf("%s: a caption says whose words they are: %q", lang, s)
			}
		}
		// The answer went to a task: said while it is the last thing said, and the way there.
		if !hasText(tt, app.L.T("said.on_it")) {
			t.Fatalf("%s: nothing says the answer landed: %q", lang, tt.Texts())
		}
		app.Receive(protocol.ServerFrame{T: "events", Events: []protocol.LogEvent{protocol.NewEvent(15, time.Now().UTC().Format(time.RFC3339), "default", "channel", protocol.OriginPartner, protocol.KindAIMsg, protocol.AIMsg{Text: "ok."})}})
		tt.Frame()
		if hasText(tt, app.L.T("said.on_it")) {
			t.Errorf("%s: still said after the partner spoke", lang)
		}
	}
}
