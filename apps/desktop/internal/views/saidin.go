package views

// D-PENDING: where the person's words were written, when it wasn't in
// Ducter. One quiet line over the first of a run of messages from one chat
// app: the app's own mark and 来自 Slack / via Slack, in the muted ink. When
// the app's thread came along (D580), 前面 6 条 / 6 earlier messages unfolds
// what was said there before these words, as plain text under who said it:
// outside data, so never Markdown, never a link and never the partner's
// bubble. The web's: apps/web/src/said-in.tsx, said-in-run.ts.

import (
	"strconv"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
	"github.com/wey-gu/ducter/apps/desktop/internal/store"
	"github.com/wey-gu/ducter/apps/desktop/internal/theme"
)

// saidApp is the chat app u was written in; "" for Ducter's own apps (the
// phone's share sheet is one of them) and where another line already says it
// (words passed on, words about an app).
func saidApp(u *protocol.UserMsg) string {
	if u == nil || u.Passed != nil || u.App != nil {
		return ""
	}
	switch u.Via {
	case "slack", "telegram", "feishu", "dingtalk", "wecom", "wechat", "imessage":
		return u.Via
	}
	return ""
}

// samePlace says whether u was written where prev was. Coming into a thread
// it hadn't read (the thread whole, not only what was missed) is another
// place in the same app.
func samePlace(prev, u *protocol.UserMsg) bool {
	if saidApp(prev) != saidApp(u) {
		return false
	}
	return u == nil || u.Thread == nil || len(u.Thread.Said) == 0 || u.Thread.Since
}

// threadCount is how many messages stood before u in its thread, those the
// bound left out counted.
func threadCount(u *protocol.UserMsg) int {
	if u.Thread == nil || len(u.Thread.Said) == 0 {
		return 0
	}
	return len(u.Thread.Said) + u.Thread.More
}

// threadFoldAt: the unfolded thread shows its last three first; from which.
func threadFoldAt(n int) int {
	if n > 4 {
		return n - 3
	}
	return 0
}

func (a *App) saidIn(c *ui.Context, e *store.Entry) {
	t := a.T
	u := e.User
	kind := saidApp(u)
	app := a.L.T("chats." + kind)
	key := "saidin:" + itoa(e.FirstSeq)
	n := threadCount(u)
	open := n > 0 && a.open[key]
	inset := t.S4 - 2 // the bubble's own: the line ends where its words do
	under := t.S1
	if open {
		under = t.S2
	}
	ui.Row(c.Key(key)).Padding(0, 0, under, 0).Children(func() {
		ui.Spacer(c)
		col := ui.Column(c).Gap(t.S1).AlignItems(ui.End).MaxWidth(t.BubbleMeasure).MaxWidthPercent(76).MinWidth(0)
		col.Children(func() {
			ui.Row(c.Key("line")).Gap(t.S3).AlignItems(ui.Center).Padding(0, inset).MinHeight(18).Children(func() {
				ui.Row(c.Key("app")).Gap(6).AlignItems(ui.Center).Children(func() {
					if src := theme.Brand(kind); src != nil {
						ui.Image(c, src).Size(14, 14).Shrink(0).AccessHidden(true)
					}
					uiText(c, keepWords(autospace(a.L.T("chats.via", app)))).FontSize(t.XS).TextColor(t.InkMuted).SingleLine()
				})
				if n > 0 {
					label := a.L.T("chats.thread.before", strconv.Itoa(n))
					if n == 1 {
						label = a.L.T("chats.thread.before.one")
					}
					chev := 1
					if open {
						chev = 2
					}
					if a.quietSmall(c, key+":more", autospace(label), app, chev) {
						a.open[key] = !a.open[key]
					}
				}
			})
			if open {
				a.saidThread(c, key, u.Thread, app)
			}
		})
	})
}

// saidThread is the thread before the words, plain text under who said it.
func (a *App) saidThread(c *ui.Context, key string, th *protocol.ChatThread, app string) {
	t := a.T
	from := threadFoldAt(len(th.Said))
	if a.open[key+":all"] {
		from = 0
	}
	ui.Column(c.Key("thread")).Gap(t.S2).Padding(t.S2+2, t.S4-2, t.S3, t.S4-2).Radius(t.RadiusMD).Background(t.Sunken).MinWidth(0).
		AlignSelf(ui.Stretch).Role(ui.RoleGroup).Label(a.L.T("chats.thread.about", app)).Children(func() {
		if from > 0 {
			if a.quietSmall(c, key+":all", autospace(a.L.T("chats.thread.more", strconv.Itoa(from))), app, 0) {
				a.open[key+":all"] = true
			}
		} else if th.More > 0 {
			// The bound left some out (D580): they are where they were written.
			uiText(c, autospace(a.L.T("chats.thread.left", strconv.Itoa(th.More), app))).FontSize(t.XS).TextColor(t.InkMuted)
		}
		for i, s := range th.Said[from:] {
			who := s.Name
			switch {
			case s.Who == "user":
				who = a.L.T("recall.thread.you")
			case who == "" && s.Who == "ducter":
				who = a.S.PersonaName
			case who == "":
				who = a.L.T("chats.thread.someone")
			}
			ui.Column(c.Key(from + i)).MinWidth(0).Children(func() {
				uiText(c, who).FontSize(t.XS).FontWeight(700).LineHeight(a.leading(1.5)).TextColor(t.InkMuted).SingleLine()
				uiText(c, autospace(s.Text)).Selectable().CopyData(autospaceCopy).FontSize(t.SM).LineHeight(leadingFor(s.Text, 1.5)).TextColor(t.InkSoft)
			})
		}
	})
}
