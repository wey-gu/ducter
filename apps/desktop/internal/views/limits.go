package views

import (
	"time"

	"github.com/egoist/mygo/ui"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
	"github.com/wey-gu/ducter/apps/desktop/internal/store"
)

// D297: a task resting on its agent's usage limit. The same words and
// shapes as the web (apps/web/src/work.tsx LimitCard, onhand.tsx
// groupLimits); the templates carry their own spaces, so they are filled
// with a.L.T, never padded.

// limitGrace is the reset's grace minute (core/src/limits.ts RESET_GRACE_MS).
const limitGrace = time.Minute

// limitAt is when a limit wait comes back: the reset itself (its grace
// minute left out), or the next try.
func (a *App) limitAt(w *protocol.Waiter) time.Time {
	at := store.ParseTime(w.At)
	if at.IsZero() {
		return at
	}
	if w.Limit != nil && w.Limit.ResetKnown {
		return at.Add(-limitGrace)
	}
	return at
}

// limitState is a limit wait as its state: 额度 3:12 恢复 / Limit resets 3:12.
func (a *App) limitState(w *protocol.Waiter) string {
	at := a.limitAt(w)
	if w.Limit != nil && w.Limit.ResetKnown && at.After(a.Now()) {
		return a.L.T("limit.state", a.soon(at))
	}
	return a.L.T("limit.state.unknown")
}

// limitNext is the On hand row's next line for a limit wait, with how far
// along toward the reset (or the next try) it is.
func (a *App) limitNext(w *protocol.Waiter) (string, float32) {
	at, from := store.ParseTime(w.At), store.ParseTime(w.ArmedAt)
	f := float32(0)
	if !at.IsZero() && !from.IsZero() && at.After(from) {
		f = min(1, max(0, float32(a.Now().Sub(from))/float32(at.Sub(from))))
	}
	return a.limitState(w), f
}

// limitCard is an opened task resting on its agent's limit, under its title
// (which says whose limit) and its state (which says when a known one resets):
// when it tries again if the reset isn't known, what used most of it, then
// 现在换 {agent} 接着做 / Hand it to {agent} now when another signed-in agent can
// take it, 先停下 / Stop here, and the choice to hand off right away next time.
func (a *App) limitCard(c *ui.Context, w *protocol.Waiter) {
	t := a.T
	l := w.Limit
	ui.Column(c.Key("limit")).Gap(t.S3).Padding(t.S1, 0, 0, 0).MaxWidth(readMeasure).Children(func() {
		var says []string
		if at := a.limitAt(w); !at.IsZero() && !l.ResetKnown {
			says = append(says, a.L.T("limit.back.unknown", a.soon(at)))
		}
		if why := a.usageWhy(l.Harness, w.TaskID); why != "" { // D591: what used most of this agent this week
			says = append(says, keepClauses(why))
		}
		if len(says) > 0 {
			a.facts(c, t.SM, t.InkMuted, says...)
		}
		ui.Row(c.Key("limitbtns")).Gap(t.S2).Children(func() {
			if l.HandTo != nil {
				if a.button(c, a.L.T("limit.handoff", harnessName(l.HandTo.Harness)), btnSecondary, t.ControlSM, t.Bg) {
					a.actWaiter("w:"+w.WaiterID+":handoff", w.WaiterID, "handoff")
				}
			}
			if a.button(c, a.L.T("limit.cancel"), btnText, t.ControlSM, t.Bg) {
				a.actWaiter("w:"+w.WaiterID+":cancel", w.WaiterID, "cancel")
			}
		})
		if l.HandTo != nil || w.LimitAuto {
			on := w.LimitAuto
			// A quiet line with its switch at the right, not a settings row.
			ui.Row(c.Key("limitauto")).Gap(t.S3).AlignItems(ui.Center).Children(func() {
				uiText(c, a.L.T("limit.auto")).FontSize(t.SM).TextColor(t.InkMuted).Shrink(1).MinWidth(0).AccessHidden(true)
				if a.switchControl(c, "limitauto", a.L.T("limit.auto"), &on) {
					a.send(protocol.SettingsSet{T: "settings_set", Patch: protocol.SettingsPatch{LimitHandoff: &on}})
				}
			})
		}
	})
}

// limitGroup is waiting tasks on one account's limit (the agent, on its
// computer, D1165), two or more (D297).
type limitGroup struct {
	harness string
	device  string
	tasks   []*store.Task
	w       *protocol.Waiter
}

// groupLimits is the waiting tasks that share one account's limit, two or
// more to a group, a known reset over a next try; in the order first met.
func (a *App) groupLimits(tasks []*store.Task) []limitGroup {
	var order []string
	by := map[string]*limitGroup{}
	for _, x := range tasks {
		w := a.S.WaiterFor(x.ID)
		if w == nil || w.Limit == nil {
			continue
		}
		device := x.Place().Device
		key := store.UsageKey(w.Limit.Harness, device)
		g := by[key]
		if g == nil {
			g = &limitGroup{harness: w.Limit.Harness, device: device, w: w}
			by[key] = g
			order = append(order, key)
		}
		g.tasks = append(g.tasks, x)
		if w.Limit.ResetKnown && !g.w.Limit.ResetKnown {
			g.w = w
		}
	}
	var out []limitGroup
	for _, h := range order {
		if len(by[h].tasks) >= 2 {
			out = append(out, *by[h])
		}
	}
	return out
}

// limitGroupHead is the one line over a group: the small ring toward the
// reset, whose limit and when, and how many carry on then.
func (a *App) limitGroupHead(c *ui.Context, g limitGroup) {
	t := a.T
	name := harnessName(g.harness)
	at := a.limitAt(g.w)
	known := g.w.Limit.ResetKnown && at.After(a.Now())
	var words string
	switch there := store.UsageKey(g.harness, g.device) != g.harness; {
	case there && known:
		words = a.L.T("limit.group.on", name, a.computerName(g.device), a.soon(at))
	case there:
		words = a.L.T("limit.group.unknown.on", name, a.computerName(g.device))
	case known:
		words = a.L.T("limit.group", name, a.soon(at))
	default:
		words = a.L.T("limit.group.unknown", name)
	}
	_, f := a.limitNext(g.w)
	ui.Row(c.Key("limithead:"+store.UsageKey(g.harness, g.device))).Gap(6).AlignItems(ui.Center).Padding(6, 14).Children(func() {
		ui.Box(c.Key("ring")).Size(12, 12).Shrink(0).AccessHidden(true).Draw(drawRing(t.InkMuted.Alpha(0.5), t.Waiting.Ink, f))
		uiText(c, words).FontSize(t.XS).FontWeight(600).TextColor(t.InkSoft).FontFeatures("tnum").SingleLine()
		ui.Box(c).Grow(1)
		uiText(c, a.L.T("limit.group.n", len(g.tasks))).FontSize(t.XS).TextColor(t.InkMuted).SingleLine()
	})
}

// limitNote is the transcript's line where the agent's limit ran out: whose,
// and apart (D291), when it resets when the agent said.
func (a *App) limitNote(b *Block) (words, at string) {
	words = a.L.T("note.limit", b.Name)
	if t := store.ParseTime(b.At); !t.IsZero() {
		at = a.L.T("limit.state", a.soon(t))
	}
	return words, at
}
