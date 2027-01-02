package views

import (
	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
	"github.com/wey-gu/ducter/apps/desktop/internal/store"
)

// D815: 说一声就改 / a setting changed by saying it. The quiet line under the partner's reply
// after a setting said in the chat (core setting-talk.ts), in the Noted line's look (notedLine:
// SM muted words, one noteAction in a noteLineRow), shown while the person hasn't spoken since:
//
//	set     改好了「免打扰」, its value apart, 撤销 (back through Settings' own write)
//	undone  改回去了「免打扰」
//	device  each device's own (the look, the interface language, an opened task's density,
//	        reading aloud; D866). Said from this Mac, it changes as the line
//	        arrives: 这台改好了「界面语言」, English, 撤销 (back to what this Mac had), then
//	        这台改回去了「界面语言」. Said elsewhere: 「界面语言」每台设备各自设, 这台用英文
//	        (on the tap), or 这台：English when it already is.
//	kept    记下了：推送它自己的分支不用先问, 在所有任务里, 收回 (D1282)
//	where   「Telegram」要你自己在设置里弄, 在设置里打开 (D663's jump, landed on its row)
//
// The words name the setting as its pane draws it (setIndex), never words from the home.
// The web's twin is set-said.tsx.

// setLinesFor are the fresh setting lines answering the same message as e,
// under the last partner message that answers it.
func (a *App) setLinesFor(e *store.Entry) []store.SetLine {
	reply := replyOf(e)
	if reply == 0 {
		return nil
	}
	var last *store.Entry
	for _, x := range a.S.Channel {
		if replyOf(x) == reply {
			last = x
		}
	}
	if last != e {
		return nil
	}
	var out []store.SetLine
	for _, n := range a.S.SetLines {
		if n.ReplyTo == reply && n.Did != "undone" && a.S.LastUserSeq < n.Seq {
			if _, ok := setEntryOf(n.ID); ok || n.Kept != nil {
				out = append(out, n)
			}
		}
	}
	return out
}

func setEntryOf(id string) (setEntry, bool) {
	for _, e := range setIndex {
		if e.id == id {
			return e, true
		}
	}
	return setEntry{}, false
}

func (a *App) setLineUndone(seq int64) bool {
	for _, n := range a.S.SetLines {
		if n.Did == "undone" && n.Of == seq {
			return true
		}
	}
	return false
}

// setSaidUnder draws the fresh setting lines under one reply.
func (a *App) setSaidUnder(c *ui.Context, e *store.Entry) {
	ls := a.setLinesFor(e)
	if len(ls) == 0 {
		return
	}
	a.underBubble(c, func() {
		for _, n := range ls {
			a.setLine(c, n)
		}
	})
}

func (a *App) setLine(c *ui.Context, n store.SetLine) {
	t := a.T
	e, _ := setEntryOf(n.ID)
	title := a.setTitle(e)
	words := func(key, s string) {
		uiText(c.Key(key), s).FontSize(t.SM).TextColor(t.InkMuted).MinWidth(0)
	}
	a.noteLineRow(c.Key("set:"+itoa(n.Seq)), func() {
		switch n.Did {
		case "kept":
			// D1282: a permission just kept: the step and exactly how wide, as Settings says it.
			if n.Kept == nil {
				return
			}
			if a.setLineUndone(n.Seq) {
				words("undone", a.L.T("standing.revoked"))
				return
			}
			step, where := a.standingWords(*n.Kept)
			words("kept", a.L.T("setsaid.kept", step))
			if where != "" {
				words("where", where)
			}
			if a.noteAction(c, "undo", a.L.T("standing.revoke"), step) {
				a.send(protocol.SettingUndo{T: "setting_undo", Seq: n.Seq})
			}
		case "removed":
			// D1073 (#782): rules dropped because the person said so, each in its own words.
			undone := a.setLineUndone(n.Seq)
			if undone {
				words("restored", a.L.T("setsaid.restored"))
			} else {
				words("removed", a.L.T("setsaid.removed"))
			}
			for i, r := range n.Rules {
				words("rule:"+itoa(int64(i)), a.L.T("setsaid.rule", r))
			}
			if !undone && a.noteAction(c, "undo", a.L.T("setsaid.undo"), a.L.T("setsaid.removed")) {
				a.send(protocol.SettingUndo{T: "setting_undo", Seq: n.Seq})
			}
		case "set":
			if a.setLineUndone(n.Seq) {
				words("undone", a.L.T("setsaid.undone", title))
				return
			}
			words("set", a.L.T("setsaid.set", title))
			if e.value != nil {
				if v := e.value(a); v != "" {
					words("value", v)
				}
			}
			if a.noteAction(c, "undo", a.L.T("setsaid.undo"), title) {
				a.send(protocol.SettingUndo{T: "setting_undo", Seq: n.Seq})
			}
		case "device":
			own, ok := a.ownSetting(n.ID)
			if !ok || !own.has(n.To) {
				// A setting or value this Mac doesn't keep: never a tap that would change
				// something else; the line opens Settings, as for one not changed by talk.
				words("where", a.L.T("setsaid.where", title))
				if a.noteAction(c, "where-go", a.L.T("setsaid.where.go"), title) {
					a.setJump(e)
				}
				return
			}
			to := n.To
			was, here := a.saidHere.changed[n.Seq]
			switch {
			case here && a.saidHere.back[n.Seq]:
				words("back", a.L.T("setsaid.device.back", title))
			case here && was != to:
				words("here", a.L.T("setsaid.device.here", title))
				words("value", own.label(to))
				if a.noteAction(c, "undo", a.L.T("setsaid.undo"), title) {
					a.saidHere.back[n.Seq] = true
					own.set(was)
				}
			default:
				words("device", a.L.T("setsaid.device", title))
				if own.now() == to {
					words("now", a.L.T("setsaid.device.now", own.label(to)))
				} else if a.noteAction(c, "device-go", a.L.T("setsaid.device.go."+n.ID+"."+to), title) {
					own.set(to)
				}
			}
		default:
			words("where", a.L.T("setsaid.where", title))
			if a.noteAction(c, "where-go", a.L.T("setsaid.where.go"), title) {
				a.setJump(e)
			}
		}
	})
}

// saidHere (D866) are the messages this Mac sent (their client ids)
// and the device lines it changed by itself: the value it had (for Undo) and
// whether Undo was tapped.
type saidHere struct {
	ids     map[string]bool
	changed map[int64]string
	back    map[int64]bool
}

func (o *saidHere) sent(id string) {
	if id == "" {
		return
	}
	if o.ids == nil {
		o.ids = map[string]bool{}
	}
	o.ids[id] = true
}

// ownSetting is a device's own setting as this Mac keeps it: its values (the
// protocol's words), its value now, the write its Settings row makes, a value's words.
type ownSetting struct {
	values []string
	now    func() string
	set    func(string)
	label  func(string) string
}

func (o ownSetting) has(v string) bool {
	for _, x := range o.values {
		if x == v {
			return true
		}
	}
	return false
}

// langWord is the protocol's "system" as Settings' language row says it ("auto").
func langWord(v string) string {
	if v == "system" {
		return "auto"
	}
	return v
}

func (a *App) ownSetting(id string) (ownSetting, bool) {
	if a.Local == nil {
		return ownSetting{}, false
	}
	switch id {
	case "theme":
		return ownSetting{[]string{"system", "light", "dark"}, a.Local.Appearance, a.SetAppearance,
			func(v string) string { return a.L.T("settings.look.mode." + v) }}, true
	case "uilang":
		return ownSetting{[]string{"system", "zh", "en"},
			func() string {
				if l := a.Local.Lang(); l != "auto" {
					return l
				}
				return "system"
			},
			func(v string) { a.SetInterfaceLanguage(langWord(v)) },
			func(v string) string { return a.L.T("settings.lang." + langWord(v)) }}, true
	case "density":
		return ownSetting{[]string{"comfortable", "compact"}, a.Local.Density, a.Local.SetDensity,
			func(v string) string { return a.L.T("density." + v) }}, true
	case "readback":
		return ownSetting{[]string{"on", "off"},
			func() string {
				if a.Local.ReadBack() {
					return "on"
				}
				return "off"
			},
			func(v string) { a.Local.SetReadBack(v == "on") },
			func(v string) string { return a.L.T("setfind." + v) }}, true
	}
	return ownSetting{}, false
}

// applyOwnLines changes this Mac at once, once, for a device line answering
// words it sent itself. Another device's words, a chat app's, or a line seen
// again after a restart never match: there the line offers the tap.
func (a *App) applyOwnLines(evs []protocol.LogEvent) {
	if len(a.saidHere.ids) == 0 {
		return
	}
	fresh := map[int64]bool{}
	for _, ev := range evs {
		if ev.Kind == protocol.KindSettingSaid {
			fresh[ev.Seq] = true
		}
	}
	for _, n := range a.S.SetLines {
		if !fresh[n.Seq] || n.Did != "device" || n.ReplyTo == 0 {
			continue
		}
		if _, done := a.saidHere.changed[n.Seq]; done {
			continue
		}
		own, ok := a.ownSetting(n.ID)
		if !ok || !own.has(n.To) || !a.saidHere.ids[a.sentWith(n.ReplyTo)] {
			continue
		}
		if a.saidHere.changed == nil {
			a.saidHere.changed, a.saidHere.back = map[int64]string{}, map[int64]bool{}
		}
		was := own.now()
		a.saidHere.changed[n.Seq] = was
		if was != n.To {
			own.set(n.To)
		}
	}
}

// sentWith is the client id the person's message at seq was sent with.
func (a *App) sentWith(seq int64) string {
	for _, e := range a.S.Channel {
		if e.User != nil && e.Event.Seq == seq {
			return e.User.ClientID
		}
	}
	return ""
}
