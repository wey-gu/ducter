package views

import (
	"fmt"
	"regexp"
	"slices"
	"strings"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/store"
)

// D1221: the cards that ask before an Auto may do more, read back into their
// lines, so the card can say first what it may now do and fold the rest. The
// home writes the card's words from a fixed form (packages/core's wordsCard);
// this reads that form and nothing else. Whatever it can't account for whole,
// or whose lines aren't the ones the card's own record names, is left as the
// home wrote it. The web's auto-ask.ts reads it the same way; both are held to
// packages/protocol/fixtures/auto-words.json.

type autoAskLine struct {
	line, under string
	removed     bool
}

type autoAskWords struct {
	lead  string
	wide  []autoAskLine // what lets it do more
	rest  []autoAskLine
	notes []string
}

type autoAskForm struct {
	wider, plain, line *regexp.Regexp
	removed, rest, ask string
	notes              []string
}

var autoAskForms = []autoAskForm{
	{
		wider: regexp.MustCompile(`(?s)^「.+」的要求这样改，会让它自己多做一些事：$`), plain: regexp.MustCompile(`(?s)^「.+」的要求要这样改：$`),
		line: regexp.MustCompile(`(?s)^(加上|去掉)(?:（在“(.+?)”下面）)?：(.*)$`), removed: "去掉", rest: "这次一起改的还有：", ask: "照这样改吗？",
		notes: []string{"字句没变，只有换行和空格不一样。", "这份文件在任务交上来之后又改过，上面是它现在的样子。"},
	},
	{
		wider: regexp.MustCompile(`(?s)^This change to what “.+” is told lets it do more by itself:$`), plain: regexp.MustCompile(`(?s)^This is what would change in what “.+” is told:$`),
		line: regexp.MustCompile(`(?s)^(Added|Removed)(?: \(under “(.+?)”\))?: (.*)$`), removed: "Removed", rest: "The rest of this change:", ask: "Change it?",
		notes: []string{"The words are the same; only line breaks and spaces differ.", "The file changed after the task handed it in; this is the file as it is now."},
	},
}

func (l autoAskLine) key() string {
	sign := "+"
	if l.removed {
		sign = "-"
	}
	return sign + l.under + "\x00" + l.line
}

func readAutoAsk(d *store.DecisionState) *autoAskWords {
	if d.Keep == nil || d.Keep.Ask != "words" {
		return nil
	}
	parts := strings.Split(d.Question, "\n\n")
	var f *autoAskForm
	for i := range autoAskForms {
		if x := &autoAskForms[i]; x.wider.MatchString(parts[0]) || x.plain.MatchString(parts[0]) {
			f = x
			break
		}
	}
	if f == nil || len(parts) < 2 || parts[len(parts)-1] != f.ask {
		return nil
	}
	out := &autoAskWords{lead: parts[0]}
	wider := f.wider.MatchString(parts[0])
	inWide := wider
	for _, p := range parts[1 : len(parts)-1] {
		into := &out.rest
		if inWide {
			into = &out.wide
		}
		m := f.line.FindStringSubmatch(p)
		switch {
		case m != nil:
			*into = append(*into, autoAskLine{line: m[3], under: m[2], removed: m[1] == f.removed})
		case inWide && p == f.rest:
			inWide = false
		case slices.Contains(f.notes, p):
			out.notes = append(out.notes, p)
		case len(*into) > 0 && len(out.notes) == 0:
			// A limit or an end of several paragraphs is one line of the change.
			(*into)[len(*into)-1].line += "\n\n" + p
		default:
			return nil
		}
	}
	// The lines that let it do more are the ones the card's record names: no more, no fewer.
	named, read := map[string]bool{}, map[string]bool{}
	if d.Keep.Words != nil {
		for _, k := range d.Keep.Words.Wide {
			named[k] = true
		}
	}
	for _, l := range out.wide {
		if !named[l.key()] {
			return nil
		}
		read[l.key()] = true
	}
	if len(named) != len(read) {
		return nil
	}
	// What it may now do comes before what no longer holds; the rest stands heading by heading.
	came := func(a, b autoAskLine) int {
		switch {
		case a.removed == b.removed:
			return 0
		case a.removed:
			return 1
		}
		return -1
	}
	slices.SortStableFunc(out.wide, came)
	heads := map[string]int{}
	for _, l := range out.rest {
		if _, ok := heads[l.under]; !ok {
			heads[l.under] = len(heads)
		}
	}
	slices.SortStableFunc(out.rest, func(a, b autoAskLine) int {
		if n := heads[a.under] - heads[b.under]; n != 0 {
			return n
		}
		return came(a, b)
	})
	return out
}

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
func openAskLines(lines []autoAskLine) int {
	room, n := 2*askCols, 0
	for n < min(4, len(lines)) && (n == 0 || room > 0) {
		w := 0
		for _, r := range lines[n].line {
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
// and for one that stands as the home wrote it.
func autoAskLead(d *store.DecisionState) string {
	if d.Keep == nil {
		return ""
	}
	if d.Keep.Ask == "set" && d.Keep.Set != nil && len(d.Keep.Set.Edits) > 0 || readAutoAsk(d) != nil {
		lead, _, _ := strings.Cut(d.Question, "\n\n")
		return strings.TrimRight(lead, "：:")
	}
	return ""
}

// change is one row of a changeBox: a line that comes or goes, or a setting
// from one value to another.
type change struct {
	label, place string
	text, short  string
	from         string
	gone         bool
}

var listMark = regexp.MustCompile(`^[-*+]\s+`)

// autoAskBox is what a Go changes in an Auto, on its card in the conversation,
// on its page and on the task that wrote the words: what lets it do more first
// and open, the rest behind its count.
func (a *App) autoAskBox(c *ui.Context, d *store.DecisionState) {
	if autoAskLead(d) == "" {
		return
	}
	var all []change
	var notes []string
	n, wide := 0, 0
	if w := readAutoAsk(d); w != nil {
		for _, l := range append(slices.Clone(w.wide), w.rest...) {
			// A list's own mark is not words; a number is.
			x := change{label: a.L.T("keep.chg.added"), text: listMark.ReplaceAllString(l.line, ""), gone: l.removed}
			if l.removed {
				x.label = a.L.T("keep.chg.removed")
			}
			if l.under != "" {
				x.place = a.L.T("keep.chg.under", l.under)
			}
			x.short = cutAskLine(x.text)
			all = append(all, x)
		}
		notes = w.notes
		if n = openAskLines(w.rest); len(w.wide) > 0 {
			n = openAskLines(w.wide)
		}
		wide = len(w.wide) - n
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
