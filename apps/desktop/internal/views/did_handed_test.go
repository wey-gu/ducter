package views

import (
	"slices"
	"testing"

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
			{protocol.DidGo{By: "handed", Words: "w", Answered: true}, &none, []string{l.T("did.go.answered", "w"), l.T("did.undoTell")}},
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
