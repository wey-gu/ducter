package views

import (
	"strings"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/store"
)

// stalledWords (D1164) are a card about a task that kept stopping, in its two weights: the question, and
// under it what leaving it stopped does (an Auto's round) and the task's last words (the web's
// packages/protocol/src/turn-end.ts). On its own page those words stand right above the card: left out.
func stalledWords(d *store.DecisionState, own bool) (q string, under []string) {
	s := d.Stalled
	for _, x := range []string{s.Leave, s.Said} {
		if x != "" {
			under = append(under, x)
		}
	}
	tail := strings.Join(under, "\n\n")
	if own && s.Ask != "" {
		if s.Leave == "" {
			return s.Ask, nil
		}
		return s.Ask, []string{s.Leave}
	}
	if tail == "" || !strings.HasSuffix(d.Question, tail) {
		return d.Question, nil
	}
	return strings.TrimSpace(strings.TrimSuffix(d.Question, tail)), under
}

// stalledUnder draws them: at the body's weight.
func (a *App) stalledUnder(c *ui.Context, under []string) {
	for i, x := range under {
		uiText(c.Key([2]any{"under", i}), autospace(x)).FontSize(a.T.MD).LineHeight(1.5).TextColor(a.T.InkSoft).Selectable().Wrap()
	}
}
