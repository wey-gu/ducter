package views

import (
	"testing"

	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
	"github.com/wey-gu/ducter/apps/desktop/internal/store"
)

// D1216: a heavy task passed over a busy computer, and says which.
func TestWhereReasonBusy(t *testing.T) {
	for lang, said := range map[i18n.Lang]string{"zh": "MacBook 现在很忙", "en": "MacBook is busy now"} {
		a := &App{L: i18n.New(lang), S: &store.Store{}}
		if got := a.whereReason(&protocol.WhereWhy{Device: "hel", Kind: "busy", Other: "MacBook"}); got != said {
			t.Errorf("%s: %q, want %q", lang, got, said)
		}
	}
}
