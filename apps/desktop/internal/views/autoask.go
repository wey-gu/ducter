package views

import (
	"fmt"
	"slices"
	"strings"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
	"github.com/wey-gu/ducter/apps/desktop/internal/store"
)

// D1221: the cards that ask before an Auto may do more, drawn from the change
// they carry (Keep.Words.Lines, Keep.Set.Edits), never from their words: what
// it may now do first, the rest folded. The web's keep.tsx autoAskOf.

// askCols is how long a line may be on the card (a wide character, as in
// Chinese, is two) before it is cut, with the way to see it whole.
const askCols = 200

func askWide(r rune) bool {
	return r >= 0x1100 && r <= 0x115F || r >= 0x2E80 && r <= 0xA4CF || r >= 0xAC00 && r <= 0xD7A3 || r >= 0xF900 && r <= 0xFAFF ||
		r >= 0xFE30 && r <= 0xFE4F || r >= 0xFF00 && r <= 0xFF60 || r >= 0xFFE0 && r <= 0xFFE6
}

// cutAskLine cuts a line at askCols, at a word's end where words have spaces;
// "" when it is short enough.
func cutAskLine(s string) string {
	w := 0
	for i, r := range s {
		w++
		if askWide(r) {
			w++
		}
		if w > askCols {
			cut := s[:i]
			if word := strings.LastIndex(cut, " "); float64(word) > float64(i)*0.8 {
				cut = cut[:word]
			}
			return strings.TrimRight(cut, " ") + "…"
		}
	}
	return ""
}

// openAskLines is how many of these lines stand open before the rest is behind
// a count: four, fewer when they are long.
func openAskLines(lines []protocol.KeepWordsLine) int {
	room, n := 2*askCols, 0
	for n < min(4, len(lines)) && (n == 0 || room > 0) {
		w := 0
		for _, r := range lines[n].Text {
			w++
			if askWide(r) {
				w++
			}
		}
		room -= min(askCols, w)
		n++
	}
	return n
}

// autoAskLead is what such a card asks, in one sentence; "" for any other ask,
// and for one without its lines, which stands as the home wrote it.
func (a *App) autoAskLead(d *store.DecisionState) string {
	k := d.Keep
	switch {
	case k == nil:
	case k.Ask == "set" && k.Set != nil && len(k.Set.Edits) > 0:
		return a.L.T("keep.chg.set", k.Title)
	case k.Ask == "words" && k.Words != nil && k.Words.Lines != nil:
		if len(wideLines(k.Words.Lines)) > 0 {
			return a.L.T("keep.chg.wider", k.Title)
		}
		return a.L.T("keep.chg.plain", k.Title)
	}
	return ""
}

// wideLines are the ones that let it do more; the home puts them first.
func wideLines(lines []protocol.KeepWordsLine) []protocol.KeepWordsLine {
	return slices.DeleteFunc(slices.Clone(lines), func(l protocol.KeepWordsLine) bool { return !l.Wide })
}

// change is one row of a changeBox: a line that comes or goes, or a setting
// from one value to another.
type change struct {
	label, place string
	text, short  string
	from         string
	gone         bool
}

// askInset is where the lines, the choices and what stands under them start on
// the card in the conversation: where the question's words do, past the
// bubble's padding, its kind mark and their gap, less the card's border.
func (a *App) askInset() float32 { return a.T.S4 - 2 + 16 + a.T.S2 - 1 }

// autoAskBox is what a Go changes in an Auto, on its card in the conversation,
// on its page and on the task that wrote the words: what lets it do more first
// and open, the rest behind its count.
func (a *App) autoAskBox(c *ui.Context, d *store.DecisionState) {
	if a.autoAskLead(d) == "" {
		return
	}
	var all []change
	var notes []string
	n, wide := 0, 0
	if d.Keep.Ask == "words" {
		w := d.Keep.Words
		for _, l := range w.Lines {
			x := change{label: a.L.T("keep.chg.added"), text: l.Text, short: cutAskLine(l.Text), gone: l.Removed}
			if l.Removed {
				x.label = a.L.T("keep.chg.removed")
			}
			if l.Under != "" {
				x.place = a.L.T("keep.chg.under", l.Under)
			}
			all = append(all, x)
		}
		if len(w.Lines) == 0 {
			notes = append(notes, a.L.T("keep.chg.layout"))
		}
		if w.FileMoved {
			notes = append(notes, a.L.T("keep.chg.fileMoved"))
		}
		more := wideLines(w.Lines)
		if n = openAskLines(w.Lines); len(more) > 0 {
			n = openAskLines(more)
		}
		wide = len(more) - n
	} else {
		for _, e := range d.Keep.Set.Edits {
			x := change{label: a.keepFieldLabel(e.Field), text: a.keepEditValue(e.Field, e.To)}
			if e.From != "" {
				x.from = a.keepEditValue(e.Field, e.From)
			}
			all = append(all, x)
		}
		n = len(all)
	}
	left := len(all) - n
	more := a.L.T("keep.chg.more", left)
	switch {
	case wide > 0:
		more = a.L.T("keep.chg.moreWide", left, wide)
	case left == 1:
		more = a.L.T("keep.chg.more.n1")
	}
	a.changeBox(c, "chg"+d.DecisionID, d.Keep.Title, all[:n], all[n:], notes, more)
}

// changeBox (D1221) is what a Go changes, line by line: each under a small
// label, what goes struck, what comes in strong ink; the rest behind one line
// with a count, opened in place. The web's ChangeBox.
func (a *App) changeBox(c *ui.Context, key, about string, shown, folded []change, notes []string, more string) {
	t := a.T
	open := a.detailsOpen(key)
	lines := func(k string, items []change, quiet bool) {
		weight := 600
		if quiet {
			weight = 400
		}
		ui.Column(c.Key(k)).Gap(t.S2).MinWidth(0).Children(func() {
			for i, x := range items {
				id := fmt.Sprintf("%s:%s:%d", key, k, i)
				ui.Column(c.Key(id)).MinWidth(0).Children(func() {
					if i == 0 || items[i-1].label != x.label || items[i-1].place != x.place {
						top := float32(0)
						if i > 0 {
							top = t.S1
						}
						ui.Row(c.Key("k")).Gap(t.S2).Wrap().Padding(top, 0, 0, 0).Children(func() {
							uiText(c, x.label).FontSize(t.XS).FontWeight(700).TextColor(t.InkSoft)
							if x.place != "" {
								uiText(c, x.place).FontSize(t.XS).TextColor(t.InkMuted)
							}
						})
					}
					words := func(k, s string, gone bool) {
						tx := uiText(c.Key(k), autospace(s)).FontSize(t.SM).LineHeight(leadingFor(s, 1.45)).TextColor(t.Ink).MinWidth(0).Selectable()
						if !gone {
							tx.FontWeight(weight)
							return
						}
						tx.Strikethrough()
						if quiet || x.from != "" {
							tx.TextColor(t.InkSoft)
						}
					}
					if x.from != "" {
						words("from", x.from, true)
					}
					if x.short == "" || a.open[id] {
						words("w", x.text, x.gone)
						return
					}
					words("w", x.short, x.gone)
					if a.quietButton(c, id, a.L.T("keep.chg.whole"), x.short, false, 1) {
						a.open[id] = true
					}
				})
			}
		})
	}
	ui.Column(c.Key(key)).Gap(t.S3).MinWidth(0).Children(func() {
		lines("shown", shown, false)
		if open && len(folded) > 0 {
			ui.Box(c.Key("rule")).Height(1).Background(t.LineSoft).AccessHidden(true)
			lines("folded", folded, true)
		}
		for i, n := range notes {
			uiText(c.Key(fmt.Sprint("note", i)), n).FontSize(t.SM).LineHeight(leadingFor(n, 1.45)).TextColor(t.InkSoft)
		}
		if len(folded) > 0 {
			label, chev := more, 1
			if open {
				label, chev = a.L.T("keep.chg.less"), 2
			}
			ui.Row(c.Key("more")).Children(func() {
				if a.quietButton(c, "det:"+key, label, about, false, chev) {
					a.open["det:"+key] = !a.open["det:"+key]
				}
			})
		}
	})
}
