package views

import (
	"slices"
	"testing"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// D1222: what was settled without asking says on whose word, and how it is
// taken back.
func TestDidHandedSaysHowItIsUndone(t *testing.T) {
	how, none := "revert the commit", ""
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		app, _ := pastApp(t, lang)
		l := i18n.New(lang)
		for _, c := range []struct {
			go_  protocol.DidGo
			undo *string
			want []string
		}{
			{protocol.DidGo{By: "handed", Words: "w"}, &none, []string{l.T("did.go.handed", "w"), l.T("did.undoTell")}},
			{protocol.DidGo{By: "handed", Words: "w", Answered: true}, &none, []string{l.T("did.go.answered"), l.T("did.undoTell")}},
			{protocol.DidGo{By: "handed"}, &none, []string{l.T("did.go.earlier"), l.T("did.undoTell")}},
			{protocol.DidGo{By: "handed"}, &how, []string{l.T("did.go.method"), l.T("did.undoHow", how)}},
		} {
			got := app.didFacts(&protocol.DidItem{Kind: "changed", Sub: "auto", At: didAt(0, 9, 0), Go: &c.go_, UndoHow: c.undo})
			for _, w := range c.want {
				if !slices.Contains(got, w) {
					t.Errorf("%s: %q is not in %q", lang, w, got)
				}
			}
		}
	}
}

// What was only decided is said apart, and is never one of the things changed.
func TestDidDecidedIsNoChange(t *testing.T) {
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		app, _ := pastApp(t, lang)
		app.OpenDid()
		none := ""
		day := func(decided ...bool) []protocol.DidItem {
			var out []protocol.DidItem
			for i, d := range decided {
				out = append(out, protocol.DidItem{ID: string(rune('a' + i)), Kind: "changed", Sub: "auto", Line: "x", At: didAt(0, 9, i), Go: &protocol.DidGo{By: "handed"}, UndoHow: &none, Decided: d})
			}
			return out
		}
		items := day(false, true, true)
		app.Receive(didResult(items, items, ""))
		tt := didTester(app)
		for _, w := range []string{pastWord(lang, "下面有 1 处改动", "1 thing changed, below"), pastWord(lang, "替你定了 2 个问题", "2 things decided for you")} {
			if !hasText(tt, w) {
				t.Errorf("%s: no %q in %q", lang, w, tt.Texts())
			}
		}
		only := day(true)
		app.Receive(didResult(only, only, ""))
		tt.Frame()
		if !hasText(tt, pastWord(lang, "替你定了 1 个问题", "1 thing decided for you")) || hasText(tt, pastWord(lang, "其他也没有", "Nothing else either")) {
			t.Errorf("%s: only a decision: %q", lang, tt.Texts())
		}
	}
}

// A step let go that nobody saw taken: no word that nothing went out, none
// that it was sent, and the count of what was settled on the day's head.
func TestDidLetGoClaimsNothing(t *testing.T) {
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		app, _ := pastApp(t, lang)
		app.OpenDid()
		none := ""
		items := []protocol.DidItem{{ID: "a", Kind: "changed", Sub: "auto", Line: "x", At: didAt(0, 9, 0), Go: &protocol.DidGo{By: "handed"}, UndoHow: &none, Decided: true, LetGo: true}}
		app.Receive(didResult(items, nil, ""))
		tt := didTester(app)
		l := i18n.New(lang)
		if hasText(tt, l.T("did.empty")) || slices.Contains(tt.Texts(), "x") {
			t.Errorf("%s: claims something nobody saw: %q", lang, tt.Texts())
		}
		for _, w := range []string{l.N("did.empty.decided", 1, 1), l.T("did.l.letGo", "x")} {
			if !hasText(tt, w) {
				t.Errorf("%s: no %q in %q", lang, w, tt.Texts())
			}
		}
	}
}

// One kind only: no filters; two, or one chosen: the bar.
func TestDidFiltersOnlyWhereThereIsAChoice(t *testing.T) {
	app, _ := pastApp(t, i18n.EN)
	app.OpenDid()
	all := didDayItems(i18n.EN)
	one := didOfKind(all, "changed")
	bar := func(kind string, of []protocol.DidItem) bool {
		app.did.kind = kind
		app.Receive(didResult(of, of, ""))
		tt := didTester(app)
		return hasText(tt, i18n.New(i18n.EN).T("did.all"))
	}
	quiet := didQuietItems(i18n.EN)
	if !bar("", quiet) || hasText(didTester(app), i18n.New(i18n.EN).T("did.f.filled")) {
		t.Error("a kind with nothing of it is offered as a filter")
	}
	if bar("", nil) || bar("", one) || !bar("", all) || !bar("changed", one) {
		t.Error("the filters show where there is nothing to choose, or hide where there is")
	}
}

// D1222: a row says what was decided first, then the question; a step is said
// as done only when Ducter took it.
func TestDidSaysWhatWasDecided(t *testing.T) {
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		app, _ := pastApp(t, lang)
		app.OpenDid()
		l := i18n.New(lang)
		none := ""
		it := func(x protocol.DidItem) protocol.DidItem {
			x.Kind, x.Sub, x.At, x.UndoHow, x.Go = firstNonEmpty(x.Kind, "changed"), "auto", didAt(0, 9, 0), &none, &protocol.DidGo{By: "handed"}
			return x
		}
		items := []protocol.DidItem{
			it(protocol.DidItem{ID: "a", Line: "loosen no check", Asked: "late comments?", Decided: true}),
			it(protocol.DidItem{ID: "b", Kind: "sent", Line: "Mark it", Step: "mark_ready", To: "acme/board#41"}),
			it(protocol.DidItem{ID: "c", Kind: "sent", Line: "Push it", Step: "push_own_branch"}),
			it(protocol.DidItem{ID: "d", Line: "fix the next", Says: "allowed", Decided: true}),
			it(protocol.DidItem{ID: "e", Line: "post it", Says: "refused", Decided: true}),
		}
		app.Receive(didResult(items, items, ""))
		tt := ui.NewTester(app.View, 1280, 1600)
		tt.Frame()
		for _, w := range []string{"loosen no check", l.T("did.asked", "late comments?"), l.T("did.l.step.mark_ready", "acme/board#41"), l.T("did.l.step.push_own_branch.none"), l.T("did.l.letGo", "fix the next"), l.T("did.l.refused", "post it")} {
			if !hasText(tt, w) {
				t.Errorf("%s: no %q in %q", lang, w, tt.Texts())
			}
		}
		for _, w := range []string{"Mark it", "Push it"} {
			if hasText(tt, w) {
				t.Errorf("%s: a step taken is said as an order: %q", lang, w)
			}
		}
	}
}
