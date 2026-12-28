package views

import (
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// D-PENDING, the author's screenshot of 2026-12-28: words written in a Slack
// thread stood in the conversation as if typed there ("here", "above"), under
// a tall empty stretch: Ducter's own hand-offs, each an empty row.

type threadSaid = struct {
	Who  string `json:"who"`
	Name string `json:"name,omitempty"`
	Text string `json:"text"`
}

func saidThreadOf(lang i18n.Lang, n int) *protocol.ChatThread {
	all := []threadSaid{
		{Who: "other", Name: "Lena", Text: appWords(lang, "落地页标题两版：\n1. 一句话把事情交出去\n2. 交代一次，做完告诉你", "Two titles for the landing page:\n1. Hand it off in one sentence\n2. Say it once, hear when it's done")},
		{Who: "other", Name: "Tomás", Text: appWords(lang, "第二版更清楚，就是有点长。", "The second is clearer, only a bit long.")},
		{Who: "user", Text: appWords(lang, "我也偏第二版。", "I lean to the second too.")},
		{Who: "ducter", Name: "Ducter", Text: appWords(lang, "第二版在手机上会折成两行。", "On a phone the second one wraps to two lines.")},
		{Who: "other", Name: "Lena", Text: appWords(lang, "那手机上换个短的？草稿在 https://example.com/drafts/landing-title-v2", "A shorter one for phones, then? The draft is at https://example.com/drafts/landing-title-v2")},
		{Who: "other", Text: appWords(lang, "今天能定吗？", "Can we settle it today?")},
	}
	return &protocol.ChatThread{App: "slack", Said: all[:n]}
}

// saidInApp: a word typed here, quiet hand-offs, then Slack (its thread before
// it), an answer, three more from Slack, one typed here, one from WeChat.
func saidInApp(t *testing.T, lang i18n.Lang, quiet int, thread *protocol.ChatThread) *App {
	t.Helper()
	app, _ := iaApp(t, lang)
	app.LocaleFixed = true
	w := func(z, e string) string { return appWords(lang, z, e) }
	var evs []protocol.LogEvent
	base := time.Now().UTC().Truncate(30 * time.Minute).Add(-20 * time.Minute) // no half hour falls among them
	n := int64(0)
	add := func(origin protocol.Origin, kind string, body any) {
		n++
		ev := mev(n, 0, "channel", origin, kind, body)
		ev.TS = base.Add(time.Duration(n) * time.Second).Format(time.RFC3339)
		evs = append(evs, ev)
	}
	you := func(m protocol.UserMsg) { add(protocol.OriginUser, protocol.KindUserMsg, m) }
	says := func(s string) { add(protocol.OriginPartner, protocol.KindAIMsg, protocol.AIMsg{Text: s}) }
	says(w("周报的草稿好了，要现在发给你看吗？", "The weekly report's draft is ready. Want to see it now?"))
	you(protocol.UserMsg{Text: w("稍后", "Later")})
	for i := 0; i < quiet; i++ {
		add(protocol.OriginPeer, protocol.KindBridgeMsg, protocol.BridgeMsg{Direction: "in", MessageID: fmt.Sprint("local-", i), Local: true, Text: "PR #12 is ready"})
	}
	you(protocol.UserMsg{Text: w("就用上面的第二版，这里再短一点。", "Use the second one above, just shorter here."), Via: "slack", Thread: thread})
	says(w("改成「说一次，做完叫你」，手机上一行放得下。", "Now \"Say it once, hear when it's done\" fits one line on a phone."))
	you(protocol.UserMsg{Text: w("好，用这个", "Good, use that"), Via: "slack"})
	you(protocol.UserMsg{Text: w("英文也改一下", "Change the English too"), Via: "slack"})
	you(protocol.UserMsg{Text: w("改完在这里说一声", "Say so here when it's done"), Via: "slack"})
	you(protocol.UserMsg{Text: w("周报也发我吧", "Send me the report as well")})
	says(w("两件都在做。", "Both are under way."))
	you(protocol.UserMsg{Text: w("晚上七点提醒我给家里打电话", "Remind me to call home at seven"), Via: "wechat"})
	app.Receive(protocol.ServerFrame{T: "events", Events: evs})
	return app
}

func oneText(t *testing.T, tt *ui.Tester, s string) ui.Rect {
	t.Helper()
	got := findTexts(tt, autospace(s))
	if len(got) != 1 {
		t.Fatalf("%q stands %d times in %q", s, len(got), tt.Texts())
	}
	return got[0]
}

func TestSaidInOncePerRun(t *testing.T) {
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		app := saidInApp(t, lang, 0, saidThreadOf(lang, 1))
		tt := passedTester(app, 1150, 1100, false)
		slack, wechat := autospace(app.L.T("chats.via", "Slack")), autospace(app.L.T("chats.via", app.L.T("chats.wechat")))
		// Two runs from Slack (the partner spoke between them), one from WeChat, none for words typed here.
		at := findTexts(tt, slack)
		if len(at) != 2 || len(findTexts(tt, wechat)) != 1 {
			t.Fatalf("%s: Slack is said %d times, WeChat %d", lang, len(at), len(findTexts(tt, wechat)))
		}
		first := oneText(t, tt, appWords(lang, "就用上面的第二版，这里再短一点。", "Use the second one above, just shorter here."))
		if gap := first.Y - (at[0].Y + at[0].H); gap < 2 || gap > 24 {
			t.Errorf("%s: the line stands %v over the words", lang, gap)
		}
		if r := at[0].X + at[0].W; r > first.X+first.W+1 {
			t.Errorf("%s: the line runs past the words' edge: %v > %v", lang, r, first.X+first.W)
		}
		// What is typed here after a run from Slack doesn't stack on it.
		b := oneText(t, tt, appWords(lang, "英文也改一下", "Change the English too"))
		cc := oneText(t, tt, appWords(lang, "改完在这里说一声", "Say so here when it's done"))
		d := oneText(t, tt, appWords(lang, "周报也发我吧", "Send me the report as well"))
		if in, out := cc.Y-b.Y, d.Y-cc.Y; out-in < 7 {
			t.Errorf("%s: words typed here stack on Slack's: %v then %v", lang, in, out)
		}
	}
}

func TestSaidInThreadUnfolds(t *testing.T) {
	app := saidInApp(t, i18n.ZH, 0, saidThreadOf(i18n.ZH, 6))
	app.S.Channel[2].User.Thread.More = 12
	tt := passedTester(app, 1150, 1300, false)
	if hasText(tt, "今天能定吗？") {
		t.Fatal("the thread shows before it is asked for")
	}
	click := func(s string) {
		t.Helper()
		at := findTexts(tt, s)
		if len(at) == 0 {
			t.Fatalf("no %q in %q", s, tt.Texts())
		}
		r := at[len(at)-1]
		tt.ClickAt(r.X+r.W/2, r.Y+r.H/2)
		tt.Frame()
		tt.Advance(400 * time.Millisecond)
	}
	click("前面 18 条")
	for _, s := range []string{"今天能定吗？", "有人", "Ducter"} {
		if !hasText(tt, s) {
			t.Errorf("no %q in %q", s, tt.Texts())
		}
	}
	if hasText(tt, autospace("第二版更清楚，就是有点长。")) {
		t.Error("the whole thread at once")
	}
	click("再往前 3 条")
	for _, s := range []string{"第二版更清楚，就是有点长。", "另有 12 条只在 Slack 里", "你"} {
		if !hasText(tt, autospace(s)) {
			t.Errorf("no %q in %q", s, tt.Texts())
		}
	}
	click("前面 18 条")
	if hasText(tt, "今天能定吗？") {
		t.Error("a second press didn't fold it")
	}
}

// Ducter's own hand-offs, a send that failed and a status its task's newer
// message took are no rows: no empty stretch where they stood.
func TestNothingToSayIsNoRow(t *testing.T) {
	gap := func(quiet int) float32 {
		tt := passedTester(saidInApp(t, i18n.ZH, quiet, nil), 1150, 1100, false)
		a, b := oneText(t, tt, "稍后"), oneText(t, tt, "就用上面的第二版，这里再短一点。")
		return b.Y - a.Y
	}
	if with, without := gap(7), gap(0); with != without {
		t.Errorf("seven quiet hand-offs push the next message %v down", with-without)
	}
	app, _ := iaApp(t, i18n.ZH)
	app.Receive(protocol.ServerFrame{T: "events", Events: []protocol.LogEvent{
		mev(1, time.Minute, "channel", protocol.OriginUser, protocol.KindUserMsg, protocol.UserMsg{Text: "发吧"}),
		mev(2, time.Minute, "channel", protocol.OriginPeer, protocol.KindBridgeMsg, protocol.BridgeMsg{Direction: "in", MessageID: "local-1", Local: true, Text: "x"}),
		mev(3, time.Minute, "channel", protocol.OriginPeer, protocol.KindBridgeMsg, protocol.BridgeMsg{Direction: "in", MessageID: "m1", Agent: "Codex", Text: "在吗"}),
	}})
	if n := len(app.rows()); n != 2 {
		t.Errorf("%d rows, want the person's words and the other agent's line", n)
	}
}

// TestSaidInShots writes the Mac's shots.
//
//	DUCTER_SHOTS=1 DUCTER_SHOTS_DIR=<repo>/.shots/said-in go test ./internal/views -run SaidInShots
func TestSaidInShots(t *testing.T) {
	if os.Getenv("DUCTER_SHOTS") == "" {
		t.Skip("DUCTER_SHOTS=1 to write the shots")
	}
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		for _, dark := range []bool{false, true} {
			for _, width := range []int{1000, 1400} {
				for _, open := range []bool{false, true} {
					app := saidInApp(t, lang, 7, saidThreadOf(lang, 6))
					if open {
						app.open["saidin:10"] = true
					}
					shotTester(t, passedTester(app, width, 1000, dark), fmt.Sprintf("mac-%d-%s-%s-%s", width, lang, map[bool]string{false: "light", true: "dark"}[dark], map[bool]string{false: "folded", true: "open"}[open]))
				}
			}
		}
	}
}
