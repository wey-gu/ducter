package views

import (
	"strings"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
	"github.com/wey-gu/ducter/apps/desktop/internal/store"
)

// D1311 (#1054): a whole batch of writes on one card. The web's WriteListBox.

// listOf is every write a card's Go covers, or nil.
func listOf(d *store.DecisionState) *protocol.WriteList {
	if d == nil || d.Write == nil {
		return nil
	}
	return d.Write.List
}

// listMost is how tall the rows stand before they scroll in their own box: six and a half, so the
// last one in sight is plainly not the last.
const listMost = 292

// writeBox is what writeListBox draws: the writes, and once the person said Go, how each went.
type writeBox struct {
	key     string
	items   []protocol.WriteListItem
	facts   []protocol.GoesFact
	note    string
	came    []protocol.ItemCame
	going   bool   // still at it
	stopped string // why the rest never began
	whole   bool   // asked for: its rows stand open though all were written
	ground  ui.Color
}

// askList is the list on a question's card, and how it goes after the Go.
func (a *App) askList(c *ui.Context, d *store.DecisionState, ground ui.Color) {
	l := listOf(d)
	if l == nil {
		return
	}
	b := writeBox{key: d.DecisionID, items: l.Items, facts: l.Facts, note: l.Note, ground: ground}
	if !openAsk(d) {
		b.note = ""
	}
	run := a.S.WriteLists[d.DecisionID]
	if run != nil {
		b.came, b.stopped = run.Came, run.Stopped
	}
	over := run != nil && run.Ended
	if call := a.S.DecisionCalls[d.DecisionID]; call != nil {
		switch call.State {
		case "done", "failed", "held", "denied":
			over = true
		}
	}
	went := d.Pending == "go"
	if d.Resolved != nil {
		went = d.Resolved.Option == "go"
	}
	b.going = went && !over
	a.writeListBox(c, b)
}

// listTally is what came of a batch, each number its own words: never more than was written.
func (a *App) listTally(came []protocol.ItemCame, n int) (words []string, inks []ui.Color, all bool) {
	t := a.T
	went, bad, unsure := 0, 0, 0
	for _, x := range came {
		switch x.S {
		case "done":
			went++
		case "failed":
			bad++
		case "lost", "unsure":
			unsure++
		}
	}
	add := func(key string, n int, ink ui.Color) { words, inks = append(words, a.L.T(key, n)), append(inks, ink) }
	if went == n {
		add("wl.all", n, t.InkSoft)
		return words, inks, true
	}
	add("wl.went", went, t.InkSoft)
	if bad > 0 {
		add("wl.refused", bad, t.Failed.Ink)
	}
	if unsure > 0 {
		add("wl.unsure", unsure, t.NeedsYou.Ink)
	}
	if left := n - went - bad - unsure; left > 0 {
		add("wl.left", left, t.InkSoft)
	}
	return words, inks, false
}

// writeListBox draws every write one Go covers: how many, then each by its whole title, opened in
// place to all it holds. A long list scrolls in its own box. After the Go the same rows say how each
// went; every one written, it is that one line, with its rows a press away.
func (a *App) writeListBox(c *ui.Context, b writeBox) {
	t := a.T
	n := len(b.items)
	if a.open == nil {
		a.open = map[string]bool{}
	}
	ended := !b.going && len(b.came) > 0
	words, inks, all := a.listTally(b.came, n)
	quiet := ended && all && !b.whole
	seen := "wl:" + b.key + ":seen"
	rows := !quiet || a.open[seen]
	ui.Column(c.Key("wl:" + b.key)).Radius(t.RadiusMD).Background(b.ground).Clip().MinWidth(0).Children(func() {
		if quiet { // one line, its rows a press away
			all := markedRow{key: "head", name: words[0], first: true, opens: true, open: a.open[seen], quiet: true, small: true}
			all.mark = func(c *ui.Context) { a.rowMark(c, signDone, nil) }
			if a.markRow(c, all) {
				a.open[seen] = !a.open[seen]
			}
			if !rows {
				return
			}
		}
		if !quiet {
			a.writeHead(c, b, ended, words, inks)
		}
		rule := func(key string) { ui.Box(c.Key(key)).Height(1).Background(t.LineSoft).Shrink(0).AccessHidden(true) }
		rule("rule")
		if len(b.facts) > 0 {
			ui.Column(c.Key("facts")).Padding(t.S3, t.S4).Children(func() { a.goesWords(c, &protocol.GoesOut{Facts: b.facts}, false) })
			rule("rule2")
		}
		if a.wlScroll == nil {
			a.wlScroll = map[string]*ui.ScrollState{}
		}
		at := a.wlScroll[b.key]
		if at == nil {
			at = &ui.ScrollState{}
			a.wlScroll[b.key] = at
		}
		box := ui.Scroll(c.Key("rows")).TrackScroll(at).MaxHeight(listMost).MinWidth(0)
		railFade(box, at)                            // more above or below
		if b.going && len(b.came) != a.wlAt[b.key] { // the one being written stays in sight
			if a.wlAt == nil {
				a.wlAt = map[string]int{}
			}
			a.wlAt[b.key] = len(b.came)
			a.wlShow, a.wlShowWait = "wl:"+b.key+":"+itoa(int64(len(b.came))), 1
		}
		box.Children(func() {
			ui.Column(c).MinWidth(0).Children(func() {
				for i := range b.items {
					a.writeRow(c, b, i, at, box)
				}
			})
		})
		var notes []string
		if ended && b.stopped != "" {
			notes = append(notes, a.L.T("wl.stop."+b.stopped))
		}
		for _, x := range b.came {
			if ended && (x.S == "lost" || x.S == "unsure") {
				notes = append(notes, a.L.T("wl.unsure.why"))
				break
			}
		}
		if b.note != "" {
			notes = append(notes, strings.Split(b.note, "\n")...)
		}
		if len(notes) > 0 {
			rule("rule3")
			ui.Column(c.Key("notes")).Gap(t.S1).Padding(t.S3, t.S4).Children(func() {
				for i, s := range notes {
					a.batchWords(c, "note"+itoa(int64(i)), s, t.InkSoft, 400)
				}
			})
		}
	})
}

func (a *App) batchWords(c *ui.Context, key, s string, ink ui.Color, weight int) ui.Element {
	return uiText(c.Key(key), keepWords(autospace(s))).FontSize(a.T.SM).FontWeight(weight).TextColor(ink).LineHeight(1.5).MinWidth(0)
}

// writeHead says how many there are, how far it is, or what came of them.
func (a *App) writeHead(c *ui.Context, b writeBox, ended bool, words []string, inks []ui.Color) {
	t := a.T
	head := ui.Row(c.Key("head")).Gap(t.S3).AlignItems(ui.Center).Padding(t.S2+1, t.S4).MinHeight(t.ControlMD).MinWidth(0)
	if b.going || ended {
		head.Role(ui.RoleStatus)
	}
	head.Children(func() {
		switch {
		case b.going:
			done := 0
			for _, x := range b.came {
				if x.S == "done" {
					done++
				}
			}
			ui.Spinner(c).Size(14, 14)
			a.batchWords(c, "going", a.L.T("wl.going", done, len(b.items)), t.InkSoft, 600)
		case ended:
			ui.Row(c.Key("tally")).Wrap().Gap(t.S3).Grow(1).Shrink(1).MinWidth(0).Children(func() {
				for i, w := range words {
					a.batchWords(c, "t"+itoa(int64(i)), w, inks[i], 600).SingleLine()
				}
			})
		default:
			a.batchWords(c, "n", a.L.T("wl.n", len(b.items)), t.InkSoft, 600)
		}
	})
}

// writeRow is one of them: its number, or how it went; its title whole; open, everything it holds.
func (a *App) writeRow(c *ui.Context, b writeBox, i int, at *ui.ScrollState, box ui.Element) {
	t := a.T
	it := b.items[i]
	key := "wl:" + b.key + ":" + itoa(int64(i))
	holds := it.Goes != nil && (it.Goes.Text != "" || len(it.Goes.Facts) > 0)
	r := markedRow{key: itoa(int64(i)), name: it.Title, first: i == 0, opens: holds, open: a.open[key], whole: true, small: true}
	sign := rowSign("")
	if i < len(b.came) {
		x := b.came[i]
		switch x.S {
		case "done":
			sign, r.said = signDone, a.L.T("wl.s.done")
		case "failed":
			sign, r.word, r.wordInk = signFailed, a.L.T("wl.s.failed"), t.Failed.Ink
		case "left":
			r.word, r.wordInk = a.L.T("wl.s.left"), t.InkSoft
		default:
			sign, r.word, r.wordInk = signNeeds, a.L.T("wl.s.unsure"), t.NeedsYou.Ink
		}
		if x.Why != "" {
			r.line = a.L.T("wl.why", x.Why)
		}
	} else if b.going && i == len(b.came) {
		sign = signWorking
	}
	r.mark = func(c *ui.Context) {
		if sign != "" {
			a.rowMark(c, sign, nil)
			return
		}
		uiText(c, itoa(int64(i+1))).FontSize(t.SM).FontWeight(500).TextColor(t.InkMuted).FontFeatures("tnum").SingleLine()
	}
	col := ui.Column(c.Key("w" + itoa(int64(i)))).MinWidth(0)
	if a.wlShow == key {
		// Just opened, or being written: seen whole where it fits, by its own box alone, never the page.
		if a.wlShowWait--; a.wlShowWait >= 0 {
			c.Invalidate()
		} else {
			a.wlShow = ""
			in, row := box.Bounds(), col.Bounds()
			if over := row.Y + row.H - in.Y - in.H + 24; over > 0 {
				to := at.Y + min(over, row.Y-in.Y)
				if c.Preferences().ReduceMotion {
					at.Y = to
				} else {
					at.ScrollTo(0, to, ui.Smooth)
				}
			}
		}
	}
	col.Children(func() {
		if a.markRow(c, r) {
			a.open[key] = !a.open[key]
			if a.open[key] {
				a.wlShow, a.wlShowWait = key, 1
				c.Invalidate()
			}
		}
		if holds && a.open[key] {
			ui.Column(c.Key("in")).Gap(t.S3).Padding(0, t.S4, t.S4, t.S4+markCol+t.S3).MinWidth(0).Children(func() { a.goesWords(c, it.Goes, false) })
		}
	})
}
