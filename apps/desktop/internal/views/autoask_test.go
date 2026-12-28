package views

import (
	"encoding/json"
	"fmt"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/client"
	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
	"github.com/wey-gu/ducter/apps/desktop/internal/store"
)

var autoAskCases = []string{"short", "six", "long", "whole", "joined", "set"}

// The cards as the home writes them (apps/web/demo-auto-words-cases.ts makes the file).
func autoAskFixture(t *testing.T, lang i18n.Lang, which string) protocol.Decision {
	t.Helper()
	raw, err := os.ReadFile("../../../../packages/protocol/fixtures/auto-words.json")
	if err != nil {
		t.Fatal(err)
	}
	all := map[string]map[string]json.RawMessage{}
	if err := json.Unmarshal(raw, &all); err != nil {
		t.Fatal(err)
	}
	var d protocol.Decision
	if err := json.Unmarshal(all[string(lang)][which], &d); err != nil {
		t.Fatal(err)
	}
	d.DecisionID, d.DefaultOption, d.Reversible = "d_auto", "hold", true
	d.Keep.ID, d.Keep.Title = "kp_shop", autoAskTitle(lang)
	if d.Keep.Words != nil {
		d.Keep.Words.Task = "t_words"
	}
	return d
}

func autoAskTitle(lang i18n.Lang) string {
	if lang == i18n.EN {
		return "Bookshop orders"
	}
	return "书店订单"
}

// Every line of the card is read back, whole, the ones that let it do more apart and first.
func TestAutoAskLines(t *testing.T) {
	want := map[string][2]int{"short": {1, 0}, "six": {4, 6}, "long": {2, 0}, "whole": {0, 28}, "joined": {2, 1}}
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		for which, n := range want {
			body := autoAskFixture(t, lang, which)
			d := &store.DecisionState{Decision: body}
			w := readAutoAsk(d)
			if w == nil || len(w.wide) != n[0] || len(w.rest) != n[1] {
				t.Fatalf("%s %s: %+v", lang, which, w)
			}
			for _, l := range append(append([]autoAskLine{}, w.wide...), w.rest...) {
				if !strings.Contains(body.Question, l.line) {
					t.Errorf("%s %s: %q isn't on the card", lang, which, l.line)
				}
			}
			for i, l := range w.wide[:max(0, len(w.wide)-1)] {
				if l.removed && !w.wide[i+1].removed {
					t.Errorf("%s %s: what goes stands before what it may now do", lang, which)
				}
			}
		}
		// A card whose lines aren't the ones its record names, or with words of another form, is left as written.
		d := &store.DecisionState{Decision: autoAskFixture(t, lang, "six")}
		d.Keep.Words.Wide = d.Keep.Words.Wide[1:]
		if autoAskLead(d) != "" {
			t.Errorf("%s: a line that lets it do more was not named", lang)
		}
		d = &store.DecisionState{Decision: autoAskFixture(t, lang, "six")}
		d.Question += "\n\nmore"
		if autoAskLead(d) != "" {
			t.Errorf("%s: words after the question were dropped", lang)
		}
	}
}

func autoAskApp(t *testing.T, lang i18n.Lang, which, place, state string) *App {
	app, _ := iaApp(t, lang)
	app.Status = client.Connected
	app.LocaleFixed = true
	w := func(zh, en string) string {
		if lang == i18n.EN {
			return en
		}
		return zh
	}
	at := func(min int) string {
		return time.Now().Add(time.Duration(min) * time.Minute).UTC().Format(time.RFC3339Nano)
	}
	title := w("合并书店订单的两份要求", "Merge the two texts for Bookshop orders")
	sheet := protocol.KeepSheet{ID: "kp_shop", Title: autoAskTitle(lang), Persona: "default", Life: "on", Since: at(-3 * 24 * 60), Run: "fresh", RoundsRun: 3, Asks: 1}
	app.Receive(protocol.ServerFrame{T: "on_hand", OnHand: &protocol.OnHand{Keeps: []protocol.KeepSheet{sheet},
		Tasks: []protocol.TaskCard{{TaskID: "t_words", Title: title, Persona: "default", Harness: "claude-code", Attention: protocol.Done, Place: protocol.Place{Kind: "none"}, OpenedAt: at(-9), UpdatedAt: at(-2)}}}})
	body := autoAskFixture(t, lang, which)
	evs := []protocol.LogEvent{
		protocol.NewEvent(1, at(-9), "default", "channel", protocol.OriginUser, protocol.KindUserMsg, protocol.UserMsg{Text: w("书店订单那个 Auto 的要求，把店里新写的那份合进去，用合好的", "Merge the shop's new notes into what the bookshop Auto is told, and use that")}),
		protocol.NewEvent(2, at(-9), "default", protocol.TaskStream("t_words"), protocol.OriginPartner, protocol.KindTaskOpen, protocol.TaskOpen{TaskID: "t_words", Title: title, Harness: "claude-code"}),
		protocol.NewEvent(3, at(-1), "default", "channel", protocol.OriginSystem, protocol.KindDecision, body),
	}
	switch state {
	case "go", "hold":
		evs = append(evs, protocol.NewEvent(4, at(0), "default", "channel", protocol.OriginUser, protocol.KindDecisionResolved, protocol.DecisionResolved{DecisionID: "d_auto", Option: state, By: "user"}))
	case "failed":
		evs = append(evs, protocol.NewEvent(4, at(0), "default", "channel", protocol.OriginUser, protocol.KindDecisionResolved, protocol.DecisionResolved{DecisionID: "d_auto", Option: "go", By: "user"}),
			protocol.NewEvent(5, at(0), "default", "channel", protocol.OriginPartner, protocol.KindAIMsg, protocol.AIMsg{Text: w("没改成：你点的时候，书店订单的要求已经在它的页面上改过了（多了“月底对一次账”）。我让那个任务在新的一份上重新合，合好再给你看。", "That didn't go in: by the time you tapped, the words had been changed on its page (“Check the books at month's end” is new). I've sent the task back to merge from the new text and will show you.")}))
	case "reading":
		evs = evs[:2]
	}
	app.Receive(protocol.ServerFrame{T: "events", Events: evs})
	if state == "reading" {
		since := at(0)
		app.Receive(protocol.ServerFrame{T: "activity", Activity: &protocol.PartnerActivity{Step: "planning", About: autoAskTitle(lang), Since: since, StepSince: since}})
	}
	app.Route = RouteConversation
	switch place {
	case "task":
		app.OpenTask("t_words")
	case "auto":
		app.openKeep("kp_shop")
		page := &protocol.KeepPage{KeepSheet: sheet, Said: w("每天早上看一遍书店的订单。", "Look at the bookshop's orders every morning.")}
		app.Receive(protocol.ServerFrame{T: "keep_result", ID: "kp_shop", Keep: page})
	case "tasks":
		app.Route = RouteOnHand
	}
	return app
}

// It asks in the conversation, on the Auto's page and on the task that wrote the words, each with its
// choices; the rest of the change opens in place, and a long line opens whole.
func TestAutoAskCard(t *testing.T) {
	for _, place := range []string{"conv", "task", "auto"} {
		app := autoAskApp(t, i18n.ZH, "six", place, "open")
		tt := ui.NewTesterWith(app.View, 1000, 820, ui.TesterOptions{})
		tt.SetTitleBar(ui.TitleBar{Height: ChromeH, Left: 78})
		todoFrames(tt, 8)
		all := strings.Join(tt.Texts(), " | ")
		for _, want := range []string{"会让它自己多做一些事", "五十元以内的退款", "给客人退款", "一起改的还有 6 行", "先不改"} {
			if !strings.Contains(all, want) {
				t.Errorf("%s: missing %q in %q", place, want, all)
			}
		}
		if strings.Contains(all, "只看，不改单子") {
			t.Errorf("%s: the rest stands open", place)
		}
		if err := tt.Click("一起改的还有 6 行"); err != nil {
			t.Fatalf("%s: %v", place, err)
		}
		todoFrames(tt, 4)
		if !hasText(tt, "只看，不改单子") {
			t.Errorf("%s: the rest didn't open", place)
		}
	}
	app := autoAskApp(t, i18n.EN, "long", "conv", "open")
	tt := ui.NewTesterWith(app.View, 1000, 820, ui.TesterOptions{})
	todoFrames(tt, 8)
	if hasText(tt, "which month's books") {
		t.Error("a very long line isn't cut")
	}
	if err := tt.Click("Show it whole"); err != nil {
		t.Fatal(err)
	}
	todoFrames(tt, 4)
	if !strings.Contains(strings.Join(tt.Texts(), " "), "which month's books") {
		t.Error("a cut line didn't open whole")
	}
}

// DUCTER_AUTOASK_SHOTS=<folder> go test ./internal/views -run AutoAskShots
func TestAutoAskShots(t *testing.T) {
	dir := os.Getenv("DUCTER_AUTOASK_SHOTS")
	if dir == "" {
		t.Skip("DUCTER_AUTOASK_SHOTS not set")
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	shot := func(which, place, state string, lang i18n.Lang, dark bool, wd int, open bool) {
		app := autoAskApp(t, lang, which, place, state)
		tt := ui.NewTesterWith(app.View, wd, 820, ui.TesterOptions{})
		tt.SetTitleBar(ui.TitleBar{Height: ChromeH, Left: 78})
		tt.SetDark(dark)
		if open {
			app.open["det:chgd_auto"] = true
		}
		for i := 0; i < 6; i++ {
			tt.Frame()
			tt.Advance(300 * time.Millisecond)
		}
		look := map[bool]string{false: "light", true: "dark"}[dark]
		name := fmt.Sprintf("%s-%s-%s-%d-%s-%s", place, which, state, wd, lang, look)
		if open {
			name += "-open"
		}
		f, err := os.Create(filepath.Join(dir, name+".png"))
		if err != nil {
			t.Fatal(err)
		}
		defer f.Close()
		if err := png.Encode(f, tt.Image()); err != nil {
			t.Fatal(err)
		}
	}
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		for _, wd := range []int{1000, 1400} {
			for _, dark := range []bool{false, true} {
				for _, place := range []string{"conv", "task", "auto"} {
					for _, which := range autoAskCases {
						if place == "task" && which == "set" {
							continue // it comes from no task
						}
						shot(which, place, "open", lang, dark, wd, false)
					}
				}
				shot("six", "conv", "open", lang, dark, wd, true)
				for _, state := range []string{"go", "hold", "failed", "reading"} {
					shot("six", "conv", state, lang, dark, wd, false)
				}
			}
			shot("six", "tasks", "open", lang, false, wd, false)
		}
	}
}
