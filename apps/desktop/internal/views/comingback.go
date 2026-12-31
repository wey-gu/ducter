package views

import (
	"strings"

	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"

	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
	"github.com/wey-gu/ducter/apps/desktop/internal/store"
)

// D1284: coming back. 你不在的时候 / While you were away: what waits for the person first (its card),
// then one row for each thing, what changed and what ended first, then one line for all that goes on.
// While they are there, no block: the newest folded words are one quiet line over the conversation's
// foot, in room the list always keeps. The web's twin is coming-back.tsx.

// awayHere says whether this block came while they were away; asked once, as for a living message.
func (a *App) awayHere(c *ui.Context, e *store.Entry) bool {
	away, ok := a.livingAway[e.FirstSeq]
	if !ok {
		away = (e.FirstSeq <= a.S.HeadSeq && a.S.Unread(e)) || !c.WindowActive() || c.WindowHidden()
		if a.fromKept && !a.S.Welcomed {
			away = false
		}
		a.livingAway[e.FirstSeq] = away
	}
	return away || protocol.WasAway(e.Away.Lines, e.Away.ReadAt)
}

// awayBefore settles, before the rows are built, which blocks show, which message holds the newest
// one, and what is said quietly instead.
func (a *App) awayBefore(c *ui.Context) {
	a.cameBack = comingBack{shown: map[int64]bool{}, own: map[int64]bool{}, row: a.cameBack.row, all: a.cameBack.all}
	var newest *store.Entry
	for _, e := range a.S.Channel {
		if e.Away == nil {
			continue
		}
		newest = e
		if !a.awayHere(c, e) {
			continue
		}
		a.cameBack.shown[e.FirstSeq] = true
		for _, l := range e.Away.Lines {
			if l.Body.Own != 0 {
				a.cameBack.own[l.Body.Own] = true
			}
		}
	}
	if newest == nil {
		return
	}
	if !a.cameBack.shown[newest.FirstSeq] {
		l := newest.Away.Lines[len(newest.Away.Lines)-1]
		// Until something newer is said, by anyone.
		if last := a.S.Channel[len(a.S.Channel)-1]; l.Body.Own == 0 && (last == newest || last.FirstSeq < l.Seq) {
			a.cameBack.now = &l
		}
		return
	}
	if !a.livingAway[newest.FirstSeq] {
		return
	}
	for i := len(a.S.Channel) - 1; i >= 0; i-- {
		e := a.S.Channel[i]
		if e.Living == nil {
			continue
		}
		if _, ok := a.livingAway[e.FirstSeq]; !ok {
			a.livingAway[e.FirstSeq] = (e.FirstSeq <= a.S.HeadSeq && a.S.Unread(e)) || !c.WindowActive() || c.WindowHidden()
		}
		if !a.livingAway[e.FirstSeq] {
			continue
		}
		for _, it := range e.Living.Items {
			if it.Kind == "decision" && openAsk(a.S.Decisions[it.DecisionID]) {
				a.cameBack.in, a.cameBack.block = e.FirstSeq, newest
				return
			}
		}
	}
}

// comingBack is what this frame's conversation shows of what came by itself.
type comingBack struct {
	shown map[int64]bool   // blocks drawn
	own   map[int64]bool   // messages a drawn block's lines stand for
	in    int64            // the living message that holds block, under its question
	block *store.Entry     //
	now   *protocol.AwayAt // they are here: the newest folded words
	row   map[int64]bool   // rows they opened
	all   map[int64]bool   // blocks whose every row shows
}

// first is the row that holds this opening's "While you were away" line, 0 without one.
func (b comingBack) first() int64 {
	if b.in != 0 {
		return b.in
	}
	var newest int64
	for seq := range b.shown {
		newest = max(newest, seq)
	}
	return newest
}

func (a *App) awayBlock(c *ui.Context, e *store.Entry, asked map[string]bool) {
	t := a.T
	var rows []protocol.AwayRow
	here := map[string]bool{}
	for _, r := range protocol.AwayRows(e.Away.Lines) {
		if r.TaskID == "" || !asked[r.TaskID] {
			rows = append(rows, r)
			here[r.TaskID] = true
		}
	}
	if len(rows) == 0 {
		return
	}
	shown := rows
	// One more is as short as the line that would say so.
	if len(rows) > protocol.AwayShown+1 && !a.cameBack.all[e.FirstSeq] {
		shown = rows[:protocol.AwayShown]
	}
	// The question's card's own frame and width.
	ui.Column(c.Key("away")).MaxWidth(t.BubbleMeasure).MaxWidthPercent(84).Label(a.L.T("living.away")).Children(func() {
		ui.Column(c).Radius(t.RadiusMD).Background(t.Surface).Border(1, t.Line).Shadow(0, t.Raised.Y-1, 0, 0, t.Raised.Color).Children(func() {
			for i, r := range shown {
				a.awayRow(c, r, i == 0)
			}
			if len(shown) < len(rows) && a.markRow(c, markedRow{key: "more", name: a.L.T("back.more", len(rows)-len(shown)), quiet: true, opens: true}) {
				if a.cameBack.all == nil {
					a.cameBack.all = map[int64]bool{}
				}
				a.cameBack.all[e.FirstSeq] = true
			}
			if w := a.underWay(here); w != "" && a.markRow(c, markedRow{key: "rest", name: w, quiet: true, opens: true}) {
				a.goTasks()
			}
		})
	})
}

// awayRow is one thing: its mark, its title, its state in a word, its words; a press opens the rest.
func (a *App) awayRow(c *ui.Context, r protocol.AwayRow, first bool) {
	t := a.T
	key := r.Stand[len(r.Stand)-1].Seq
	open := a.cameBack.row[key]
	task := a.S.Task(r.TaskID)
	word, ink := "", t.InkSoft
	switch r.Mark {
	case "changed":
		word = a.L.T("back.changed")
	case "done":
		word, ink = a.L.T("subject.done"), t.Done.Ink
	case "failed":
		word, ink = a.L.T("subject.failed"), t.Failed.Ink
	}
	words := func(l protocol.AwayAt) string { return keepWords(autospace(plainWords(l.Words()))) }
	mr := markedRow{key: "away:" + r.Subject, name: r.Title, line: words(r.Stand[0]), word: word, wordInk: ink, whole: r.Stand[0].Body.Own != 0, first: first, opens: true, open: open}
	if mr.name == "" {
		mr.name, mr.line = r.Stand[0].Body.Line, ""
	}
	for _, l := range r.Stand[1:] {
		mr.also = append(mr.also, words(l))
	}
	for _, l := range r.Stand {
		if l.Body.Was != "" {
			mr.also = append(mr.also, keepWords(autospace(a.L.T("back.was", l.Body.Was))))
			break
		}
	}
	mr.mark = func(c *ui.Context) {
		switch {
		case r.Mark == "changed":
			ui.Box(c.Key("m")).Size(markSize, markSize).Shrink(0).AccessHidden(true).Draw(drawChangedMark(t.InkSoft, t.Surface))
		case r.Mark == "done":
			a.rowMark(c, signNew, nil)
		case r.Mark == "failed":
			a.rowMark(c, signFailed, nil)
		case task != nil:
			a.rowMark(c, a.signOf(task), task)
		default:
			a.rowMark(c, signGoing, nil)
		}
	}
	ui.Column(c.Key("row:" + r.Subject)).Children(func() {
		if a.markRow(c, mr) {
			if a.cameBack.row == nil {
				a.cameBack.row = map[int64]bool{}
			}
			a.cameBack.row[key] = !open
		}
		if !open {
			return
		}
		ui.Column(c.Key("in")).Gap(t.S3).Padding(0, t.S4, t.S4, t.S4+markCol+t.S3).Children(func() {
			for _, l := range r.Stand {
				if rest := l.Rest(); rest != "" {
					ui.Column(c.Key("rest:" + itoa(l.Seq))).Selectable().CopyData(autospaceCopy).MinWidth(0).Children(func() {
						markdown.View(c, mdBreaks(mdSpace(rest)), a.askOptions(t.SM, 400, leadingFor(rest, 1.5)))
					})
				}
			}
			for _, l := range r.Behind {
				ui.Row(c.Key("was:" + itoa(l.Seq))).Gap(t.S3).AlignItems(ui.Start).Children(func() {
					uiText(c.Key("at"), clockOf(l.TS)).FontSize(t.SM).LineHeight(1.5).TextColor(t.InkMuted).FontFeatures("tnum").SingleLine().Shrink(0)
					uiText(c.Key("line"), autospace(l.Body.Line)).FontSize(t.SM).LineHeight(1.5).TextColor(t.InkMuted).Wrap().Shrink(1).MinWidth(0)
				})
			}
			if task != nil {
				ui.Row(c.Key("go")).Children(func() {
					if a.buttonFor(c, a.L.T("back.open"), r.Title, btnSecondary, t.ControlSM, t.Surface) {
						a.OpenTask(task.ID)
					}
				})
			}
		})
	})
}

// underWay is what goes on without them, in one line.
func (a *App) underWay(here map[string]bool) string {
	b := a.S.Board()
	n := func(lane int) (n int) {
		for _, x := range b.Lanes[lane] {
			if !here[x.ID] {
				n++
			}
		}
		return n
	}
	working, waiting := n(int(store.LaneWorking)), n(int(store.LaneWaiting))
	switch {
	case working == 0 && waiting == 0:
		return ""
	case waiting == 0:
		return a.L.T("back.working", working)
	case working == 0:
		return a.L.T("back.waiting", waiting)
	}
	return a.L.T("back.both", working, waiting)
}

// nowRoom is the room under the last message, kept whether or not there is a line in it.
const nowRoom = 28

// quietNow floats over the list's foot while they are at its end: it comes and goes and moves nothing.
func (a *App) quietNow(c *ui.Context) {
	l := a.cameBack.now
	if l == nil || !a.list.AtEnd() || a.thinking() {
		return
	}
	t := a.T
	task := a.S.Task(l.Body.TaskID)
	ui.Row(c.Key("nowline")).PassThrough().Absolute().Left(0).Right(0).Bottom(2).Padding(0, t.S5).Justify(ui.Center).Children(func() {
		ui.Row(c).PassThrough().Grow(1).MaxWidth(convWidth).Children(func() {
			row := ui.Row(c.Key("line:"+itoa(l.Seq))).Gap(t.S2).AlignItems(ui.Center).Height(nowRoom-4).Padding(0, t.S1).Shrink(1).MinWidth(0).Label(strings.TrimSpace(l.Body.Title + " " + l.Body.Line))
			if task != nil {
				row.Role(ui.RoleButton).Focusable().Cursor(ui.CursorPointer)
				if row.Clicked() {
					a.OpenTask(task.ID)
				}
			}
			if !c.Preferences().ReduceMotion {
				row.Opacity(row.AnimateTo("in", 1, t.Hover))
			}
			row.Children(func() {
				if l.Body.Title != "" {
					uiText(c.Key("title"), autospace(l.Body.Title)).FontSize(t.XS).FontWeight(600).TextColor(t.InkSoft).SingleLine().Shrink(0)
				}
				uiText(c.Key("words"), autospace(l.Body.Line)).FontSize(t.XS).TextColor(t.InkMuted).SingleLine().Shrink(1).MinWidth(0)
				if task != nil {
					ui.Box(c.Key("chev")).Size(12, 12).Shrink(0).AccessHidden(true).Draw(drawChevron(t.InkMuted, false))
				}
			})
		})
	})
}

// drawChangedMark is 有变化 / Changed: what they were told is no longer so. The web's RowMark "changed".
func drawChangedMark(disc, ink ui.Color) func(p *ui.Painter, r ui.Rect) {
	return func(p *ui.Painter, r ui.Rect) {
		k := min(r.W, r.H) / 20
		x, y := r.X, r.Y
		var c, l ui.Path
		c.Circle(x+10*k, y+10*k, 8.4*k)
		p.FillPath(&c, disc)
		l.MoveTo(x+6.6*k, y+8.2*k)
		l.LineTo(x+13.4*k, y+8.2*k)
		l.LineTo(x+11.4*k, y+6.2*k)
		l.MoveTo(x+13.4*k, y+11.8*k)
		l.LineTo(x+6.6*k, y+11.8*k)
		l.LineTo(x+8.6*k, y+13.8*k)
		p.StrokePath(&l, 1.8*k, ink)
	}
}
