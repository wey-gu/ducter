package views

import (
	"strings"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
	"github.com/wey-gu/ducter/apps/desktop/internal/store"
)

// D1167: an answer is a turn of the conversation, and the side it stands on says whose. What the
// person typed is a message of theirs, whole; what they tapped is a short turn of theirs in the
// same shape, soft, since a tap is lighter than words. Neither carries a caption: 你说 / You said
// repeats what the side and the colour already say. What they did not say (a default that went,
// Ducter's word for them, what happened by itself) is the partner's to say, on its side.

// saidTurn is how an answered ask reads. words is what the person said ("" when they said nothing)
// and typed whether they wrote it; line is what the partner says about it ("" when nothing).
func (a *App) saidTurn(d *store.DecisionState) (words string, typed bool, line string) {
	if w := a.homeWords(d); w != "" {
		return "", false, w
	}
	opt, text, always := d.Pending, d.PendingText, false
	if d.Resolved != nil {
		opt, text, always = d.Resolved.Option, d.Resolved.Text, d.Resolved.Always
	}
	switch opt {
	case "reply":
		if strings.TrimSpace(text) == "" {
			return "", false, ""
		}
		return text, true, ""
	case "hold":
		words = a.holdLabel(d) // D1187: the button they tapped: 不借, 先停着 (D1164), else 先等等
		if d.Where != nil {
			line = a.L.T("where.ask.waited", d.Where.Device)
		}
		return words, false, line
	}
	if always {
		line = a.L.T("always.after") // D601: this kind goes without asking now
		if d.Always != nil && d.Always.Task {
			line = a.L.T("always.task.after") // D1302
		}
	} else if d.AfterGo != "" {
		line = d.AfterGo // D950: what the Go also did
	}
	return a.goLabel(d), false, line
}

// answeredLine is an answered ask: the person's turn, the partner's line, or both.
func (a *App) answeredLine(c *ui.Context, d *store.DecisionState) {
	if d.Resolved != nil && d.Resolved.MsgSeq != 0 {
		return // D236: answered by a reply: its words show as that bubble, not here
	}
	if d.Resolved != nil && d.Resolved.By == "standin" && d.Resolved.Standin != nil && !a.S.TakenBack(d.DecisionID) {
		a.standInAnswered(c, d) // D967: the partner's side, under its question
		return
	}
	t := a.T
	words, typed, line := a.saidTurn(d)
	ui.Column(c.Key("said:" + d.DecisionID)).Gap(t.S2).Children(func() {
		switch {
		case typed:
			a.userBubble(c, words, d.Resolved == nil)
		case words != "":
			a.tapBubble(c, words, d.Resolved == nil)
		}
		if line != "" {
			a.underBubble(c, func() {
				uiText(c.Key("line"), autospace(line)).FontSize(t.SM).TextColor(t.InkMuted).LineHeight(leadingFor(line, 1.5))
			})
		}
		a.onItLine(c, d)
	})
}

// tapBubble is a choice the person tapped, said by them.
func (a *App) tapBubble(c *ui.Context, words string, pending bool) {
	t := a.T
	r := t.BubbleRadius
	ui.Row(c.Key("tap")).Children(func() {
		ui.Spacer(c)
		b := uiText(c, autospace(words)).Selectable().CopyData(autospaceCopy).FontSize(t.Bubble).LineHeight(leadingFor(words, 1.5)).
			TextColor(t.OnTapBubble).Background(t.TapBubble).Padding(t.S2, t.S4-2).Radius(r[0], r[1], r[2], r[3]).
			MaxWidth(t.BubbleMeasure).MaxWidthPercent(76).TransformOrigin(1, 0.5)
		a.replyMenu(c, b, nil, words)
		if pending {
			b.Opacity(0.7)
		}
	})
}

// onItLine says an answer reached the task it was for: while that answer is the last thing said and
// the task is working, one quiet line under it, the way to the task. The partner says nothing about
// an answer it only passed on, so without this the last words on screen would sit unanswered.
func (a *App) onItLine(c *ui.Context, d *store.DecisionState) {
	if d.TaskID == "" || d.Resolved == nil || d.Resolved.By != "user" || d.Resolved.Option == "hold" || a.Route != RouteConversation {
		return
	}
	task := a.S.Task(d.TaskID)
	if task == nil || task.Attention() != protocol.Working || !a.answerLast(d) {
		return
	}
	t := a.T
	ui.Row(c.Key("on-it-row")).Padding(0, t.S2, 0, 0).Children(func() {
		ui.Spacer(c)
		if a.quietButtonLead(c, "on-it", a.L.T("said.on_it"), task.Title(), false, 0, func() {
			ui.Box(c.Key("pulse")).Size(16, 16).Shrink(0).AccessHidden(true).Draw(drawPulseDisc(t.Working.Dot, phaseOf("said"+d.DecisionID), a.aliveResting(c)))
		}) {
			a.OpenTask(task.ID)
		}
	})
}

// answerLast is whether nothing in the conversation came after this ask's answer.
func (a *App) answerLast(d *store.DecisionState) bool {
	if len(a.pending) > 0 || a.thinking() || len(a.S.Channel) == 0 {
		return false
	}
	e := a.S.Channel[len(a.S.Channel)-1]
	if e.Decision != nil {
		return e.Decision.DecisionID == d.DecisionID
	}
	if e.Living != nil {
		items := a.livingItems(e)
		return len(items) > 0 && items[len(items)-1].DecisionID == d.DecisionID
	}
	return e.AI != nil && e.AI.DecisionID == d.DecisionID
}

// endsYours says whether a row's last word is the person's: a message of theirs, or an ask they
// answered in it. What follows is then a new turn.
func (a *App) endsYours(r row) bool {
	if r.pending != nil || (r.entry != nil && r.entry.User != nil) {
		return true
	}
	if r.entry == nil || r.entry.Decision == nil {
		return false
	}
	d := a.S.Decisions[r.entry.Decision.DecisionID]
	if d == nil || openAsk(d) || !genericAsk(d) {
		return false
	}
	words, _, line := a.saidTurn(d)
	return words != "" && line == ""
}
