package views

import (
	"image/png"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// D300's Mac screens, zh and en:
//
//	DUCTER_DID_SHOTS=1 DUCTER_SHOTS_DIR=<repo>/.shots/d300 go test ./internal/views -run DidShots
//
// a full day at 1280×820 and 900×700, the empty day, a filter, a search
// with its one result, and On hand's end line.
func TestDidShots(t *testing.T) {
	if os.Getenv("DUCTER_DID_SHOTS") == "" {
		t.Skip("DUCTER_DID_SHOTS=1 to write the shots")
	}
	dir := shotsDir(t)
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		app, _ := pastApp(t, lang)
		tt := ui.NewTesterWith(app.View, 1280, 820, ui.TesterOptions{Preferences: ui.Preferences{ReduceMotion: true}})
		tt.SetScale(2)
		tt.SetTitleBar(ui.TitleBar{Height: ChromeH, Left: 78})
		shot := func(name string, w, h int) {
			t.Helper()
			tt.SetSize(w, h)
			for i := 0; i < 4; i++ {
				tt.Frame()
				tt.Advance(200 * time.Millisecond)
			}
			f, err := os.Create(filepath.Join(dir, "mac-did-"+name+"-"+string(lang)+".png"))
			if err != nil {
				t.Fatal(err)
			}
			defer f.Close()
			if err := png.Encode(f, tt.Image()); err != nil {
				t.Fatal(err)
			}
		}
		all := didDayItems(lang)
		app.OpenDid()
		app.did.focusField = false
		app.Receive(didResult(all, all, ""))
		shot("day", 1280, 820)
		shot("day-narrow", 900, 700)
		shot("day-tall", 1280, 1900)
		// A filter: Changed.
		app.did.kind = "changed"
		app.Receive(didResult(didOfKind(all, "changed"), all, ""))
		shot("filter", 1280, 820)
		// The search "hotel" / "酒店".
		app.did.kind = ""
		app.did.q = pastWord(lang, "酒店", "hotel")
		app.Receive(didResult([]protocol.DidItem{all[5]}, all, ""))
		shot("search", 1280, 820)
		// Nothing found.
		app.did.q = "kyoto"
		app.Receive(didResult(nil, all, ""))
		shot("none", 1280, 820)
		// The empty day.
		app.did.q = ""
		quiet := didQuietItems(lang)
		app.Receive(didResult(quiet, quiet, ""))
		shot("empty", 1280, 820)
		shot("empty-narrow", 900, 700)
		// D1222, at 1000 in both themes: a day with steps let go that nobody saw taken, one with choices of method only, one with a step Ducter took.
		word := func(zh, en string) string { return pastWord(lang, zh, en) }
		undo, tell := word("撤掉那个提交", "revert that commit"), ""
		who := didTask("t1", word("修好空看板导出", "Fix the empty-board export"))
		own := protocol.DidItem{ID: "e1", Kind: "changed", Sub: "auto", At: didAt(0, 9, 12), Line: word("在导出器里判空", "Guard in the exporter"), Asked: word("在导出器里判空，还是在调用处判空？", "Guard in the exporter, or where it is called?"), Who: who, Go: &protocol.DidGo{By: "handed"}, UndoHow: &undo, Decided: true}
		let := protocol.DidItem{ID: "e2", Kind: "changed", Sub: "auto", At: didAt(0, 9, 40), Line: word("把检查结果发到 #41", "Post the check results on #41"), Who: who, Go: &protocol.DidGo{By: "handed"}, UndoHow: &tell, Decided: true, LetGo: true}
		sent := protocol.DidItem{ID: "e3", Kind: "sent", Sub: "auto", At: didAt(0, 10, 5), Line: word("把 #41 标成可以审查", "Mark #41 ready for review"), Step: "mark_ready", To: "acme/board#41", Who: who, Go: &protocol.DidGo{By: "handed", Words: word("修一下，开 PR，一路跟到合并", "Fix it, open a PR and see it through")}, UndoHow: &tell, Link: "https://github.com/acme/board/pull/41"}
		told := protocol.DidItem{ID: "e4", Kind: "changed", Sub: "auto", At: didAt(0, 9, 5), Line: word("按最稳的来，不要放松检查；晚到的评论照样看，看完再合", "Take the soundest way and loosen no check; late comments are still read before anything is merged"), Asked: word("评论可能在合并后才被看到，可以吗？", "Is it all right that a late comment is only seen after the merge?"), Who: who, Go: &protocol.DidGo{By: "handed", Answered: true, Words: "w"}, UndoHow: &tell, Decided: true}
		for name, items := range map[string][]protocol.DidItem{"let": {let, own, told}, "quiet-own": {own, told}, "sent": {all[2], sent, let, own}} {
			app.Receive(didResult(items, items, ""))
			for _, dark := range []bool{false, true} {
				tt.SetDark(dark)
				shot(name+"-1000"+map[bool]string{true: "-dark"}[dark], 1000, 700)
			}
			tt.SetDark(false)
		}
		// On hand: its quiet last line.
		app.Receive(protocol.ServerFrame{T: "on_hand", OnHand: &protocol.OnHand{Tasks: []protocol.TaskCard{
			{TaskID: "t_on1", Title: pastWord(lang, "Compaction 调度的退避参数", "Back-off for the compaction scheduler"), Project: "hawdb", Harness: "claude-code", Attention: protocol.Working, OpenedAt: pastNow.Add(-20 * time.Minute).UTC().Format(time.RFC3339), UpdatedAt: pastNow.UTC().Format(time.RFC3339)},
		}}})
		app.Route = RouteOnHand
		shot("onhand-end", 1280, 820)
	}
}
