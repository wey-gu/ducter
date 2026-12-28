package views

// D1212 (design/backup.md): 备份 / Backup in Settings › 在哪儿运行 / Where it runs: one row, then one page that
// says where backups stand. The card with the place keeps its spot from the first look at it to every night
// after; only what changed comes in. The web's backup-settings.tsx.

import (
	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/backup"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// backupRow is the row, where the home has backups to speak of.
func (a *App) backupRow(c *ui.Context) {
	st := a.backupNow()
	if !st.Known {
		return
	}
	a.group(c, "backup", "", "", func() {
		facts, bad := a.backupFacts(st.View)
		if a.goRow(c, "backup", a.clayTile(c, "set_folders", false), a.L.T("bk.row"), facts, bad) {
			a.openMove("backup")
			a.Backup.Nudge()
		}
	})
}

func (a *App) backupScreen() backupScreen {
	return backupScreenOf(a.backupNow().View, a.bk.open, a.bk.shut, a.bk.anew, a.backupPicks())
}

// backupHead is the page's title and what the way back is called.
func (a *App) backupHead() (title, up string) {
	v, s := a.backupNow().View, a.backupScreen()
	up = a.L.T("settings.tab.run")
	if s.change {
		up = a.L.T("bk.row")
	}
	switch s.id {
	case "places":
		return a.L.T("bk.where"), up
	case "folder":
		return a.L.T("bk.folder.title"), a.L.T("bk.where")
	case "bucket":
		return a.L.T("bk.bucket.title"), a.L.T("bk.where")
	case "pass":
		title, _, _ = a.passSaid(v.Backup)
		return title, up
	}
	return a.L.T("bk.row"), up
}

// backupUp is a step back inside the page; false: the page itself closes.
func (a *App) backupUp() bool {
	s, b := a.backupScreen(), &a.bk
	switch {
	case b.sure != "" && s.id == "status":
		b.sure = ""
	case s.id == "folder" || s.id == "bucket":
		a.backupOpen("places", -1)
	case s.change:
		a.backupOpen("", -1)
	default:
		return false
	}
	return true
}

// backupOpen goes to a page inside this one, and puts away what the last try said.
func (a *App) backupOpen(open string, turn float32) {
	b := &a.bk
	b.open, b.shut, b.sure, b.turn = open, brokeKey(a.backupNow().View.Broke), "", turn
}

// backupPage is the page under its title.
func (a *App) backupPage(c *ui.Context) {
	t := a.T
	st, s := a.backupNow(), a.backupScreen()
	key := s.id
	if key == "checking" {
		key = "status" // the same card
	}
	body := ui.Column(c.Key("bk-body:" + key)).Gap(t.S4).AlignItems(ui.Stretch)
	a.enter(c, body)
	body.Children(func() {
		switch s.id {
		case "places":
			a.backupWhere(c, st, s)
		case "folder", "bucket":
			a.backupForm(c, st, s)
		case "checking":
			a.backupChecking(c, st)
		case "pass":
			a.backupPass(c, st, s.broke)
		default:
			a.backupStatus(c, st, s.broke)
		}
	})
	if !st.QuietSince.IsZero() {
		if left := backup.QuietAfter - a.Now().Sub(st.QuietSince); left > 0 {
			c.After(left)
		} else {
			home, _ := a.backupHome()
			a.backupHeard(c, a.bkT("bk.quiet", home))
			return
		}
	}
	if st.Missed != "" {
		a.backupHeard(c, a.L.T("mv.unsent"))
	}
}

func (a *App) backupHeard(c *ui.Context, text string) {
	t := a.T
	uiText(c.Key("bk-heard"), keepClauses(text)).FontSize(t.SM).LineHeight(a.leading(1.5)).TextColor(t.InkSoft).Role(ui.RoleStatus)
}

// ---------- the page's pieces ----------

func (a *App) backupLead(c *ui.Context, key, text string) {
	t := a.T
	uiText(c.Key("bk-lead:"+key), keepClauses(text)).FontSize(t.MD).LineHeight(a.leading(1.55)).TextColor(t.InkSoft)
}

// backupBtn is a button that says one verb: while it is on its way it is the same button at work.
func (a *App) backupBtn(c *ui.Context, st backup.State, verb, label string, kind btnKind, h float32, on ui.Color, off bool) bool {
	if st.Doing == verb || verb == "now" && st.Making {
		a.busyButton(c, label, "", h, on)
		return false
	}
	return a.buttonForState(c, label, "", kind, h, on, off)
}

// backupWhat is what a backup holds and what it doesn't, said wherever one is turned on; at, where it is kept.
func (a *App) backupWhat(c *ui.Context, at string) {
	t := a.T
	part := func(key, title, body string, sel bool) {
		ui.Column(c.Key("what:" + key)).Children(func() {
			uiText(c, title).FontSize(t.SM).FontWeight(700).LineHeight(a.leading(1.5)).TextColor(t.InkSoft)
			tx := uiText(c, body).FontSize(t.SM).LineHeight(a.leading(1.5)).TextColor(t.InkMuted)
			if sel {
				tx.Selectable()
			}
		})
	}
	ui.Column(c.Key("bk-what")).Gap(t.S3).Padding(t.S1, t.S5).Children(func() {
		part("in", a.L.T("bk.in"), keepClauses(a.L.T("bk.in.what")), false)
		part("out", a.L.T("bk.out"), keepClauses(a.L.T("bk.out.what")), false)
		if at != "" {
			part("at", a.L.T("bk.at"), at, true)
		}
	})
}

// backupHereNote: a folder on that computer's own disk goes with it.
func (a *App) backupHereNote(c *ui.Context, p *protocol.BackupPlace) {
	if p != nil && p.Here {
		home, _ := a.backupHome()
		a.backupNotice(c, "bk-here", noticeInfo, whySaid{how: a.bkT("bk.here", home)}, "", nil)
	}
}

// ---------- choosing a place ----------

func (a *App) backupWhere(c *ui.Context, st backup.State, s backupScreen) {
	t := a.T
	off := st.View.Backup
	a.backupLead(c, "where", a.L.T("bk.where.how"))
	if w := s.broke; w != nil {
		tone, sub := noticeAlert, ""
		var act func()
		if w.Why == "another" {
			tone = noticeInfo
			act = func() { a.besideBtn(c, st, t.Bg) }
		}
		if w.Last != "" {
			sub = a.bkT("bk.another.last", a.backupWhenIn(w.Last))
		}
		a.backupNotice(c, "bk-why", tone, a.backupWhy(w.Why, w.Place, true), sub, act)
	} else if l := off.Left; off.At == "off" && l != nil {
		if l.Last != "" {
			a.backupLead(c, "left", a.bkT("bk.left", l.Place.Name, a.backupWhenIn(l.Last)))
		} else {
			a.backupLead(c, "left", a.bkT("bk.left.none", l.Place.Name))
		}
	}
	a.backupPlaces(c, off.Offers, func(o protocol.PlaceOffer) { a.backupUse(protocol.PlacePick{Offer: o.ID}) }, func() {
		if !a.backupPicks() {
			a.backupOpen("folder", 1)
			return
		}
		a.pickBackupFolder(a.L.T("bk.folder.title"), a.L.T("bk.use"), func(p string) {
			if a.mv.sub == "backup" && a.backupScreen().id == "places" { // still asked for
				a.backupUse(protocol.PlacePick{Folder: p})
			}
		}, func() { a.backupOpen("folder", 1) })
	}, func() { a.backupOpen("bucket", 1) }, nil)
	// By choice, and never what it starts as: there is one that opens what is there already.
	if s.change || off.At == "off" && off.Left != nil {
		a.group(c, "bk-fresh", "", "", func() {
			v := a.bk.fresh
			var on bool
			a.row(c, "bk-fresh", a.L.T("bk.with.new"), a.L.T("bk.with.new.line"), func() {
				on = a.switchControl(c, "bk-fresh", a.L.T("bk.with.new"), &v)
			})
			if on {
				a.bk.fresh = v
			}
		})
	}
	a.backupWhat(c, "")
}

func (a *App) besideBtn(c *ui.Context, st backup.State, on ui.Color) {
	if a.backupBtn(c, st, "use", a.L.T("bk.another.beside"), btnSecondary, a.T.ControlSM, on, false) {
		a.backupBeside()
	}
}

// backupNotAnew is a new passphrase that didn't come to be, said where it was asked for; or one that nobody was
// ever shown, which can't have been written down.
func (a *App) backupNotAnew(c *ui.Context, w *protocol.BackupBroke) {
	if w != nil && w.Why == "failed" && !a.bk.anew {
		a.backupNotice(c, "bk-unseen", noticeAlert, whySaid{a.L.T("bk.pass.unseen"), a.L.T("bk.pass.unseen.how")}, "", nil)
	} else if w != nil {
		why := a.backupWhy(w.Why, w.Place, false)
		a.backupNotice(c, "bk-not-anew", noticeAlert, whySaid{a.L.T("bk.new.no"), a.bkT("bk.err", why.title, why.how)}, "", nil)
	}
}

func (a *App) backupForm(c *ui.Context, st backup.State, s backupScreen) {
	t := a.T
	b, kind := &a.bk, s.id
	why := ""
	var place *protocol.BackupPlace
	if w := s.broke; w != nil && w.Place != nil && w.Place.Kind == kind {
		why, place = w.Why, w.Place
		if k := brokeKey(w); b.seed != k { // a try that ended before this page opened
			b.seed = k
			b.form.fill(place)
		}
	}
	pick := b.form.pick(kind)
	send := func() {
		if p := b.form.pick(kind); p != nil {
			a.backupUse(*p)
		}
	}
	if kind == "bucket" {
		ui.Column(c.Key("bk-how")).Gap(t.S1).AlignItems(ui.Start).Children(func() {
			a.backupLead(c, "bucket", a.L.T("bk.bucket.how"))
			a.bucketHelp(c)
		})
	}
	a.moveCard(c, "bk-form", true, func() { a.placeFields(c, kind, &b.form, why, place, send) })
	hint := ""
	if b.fresh {
		hint = a.L.T("bk.with.new.on")
	}
	a.moveGo(c, hint, func() {
		if a.backupBtn(c, st, "use", a.L.T("bk.use"), btnPrimary, t.ControlMD, t.Bg, pick == nil) {
			send()
		}
	})
}

// ---------- the place, looked at ----------

func (a *App) backupChecking(c *ui.Context, st backup.State) {
	t := a.T
	b := st.View.Backup
	a.backupLead(c, "status", a.L.T("bk.checking.how"))
	a.group(c, "bk-card", "", "", func() {
		if p := b.Place; p != nil {
			a.placeHead(c, p.Kind, p.App, p.Name, p.Account)
		}
		a.tileRowNow(c, func() {
			ui.Row(c.Key("bk-look")).Gap(t.S2).AlignItems(ui.Center).Role(ui.RoleStatus).Children(func() {
				ui.Box(c).Size(14, 14).Shrink(0).Center().AccessHidden(true).Children(func() { ui.Spinner(c).Size(12, 12) })
				uiText(c, a.L.T("bk.checking")).FontSize(t.MD).FontWeight(700).LineHeight(a.leading(1.4))
			})
		}, nil)
	})
	if b.Asks {
		home, _ := a.backupHome()
		a.backupNotice(c, "bk-asks", noticeInfo, whySaid{how: a.bkT("bk.asks", home)}, "", nil)
	}
	if b.Was != nil {
		a.backupLead(c, "was", a.bkT("bk.checking.was", b.Was.Name))
	}
	a.moveGo(c, "", func() {
		if a.backupBtn(c, st, "cancel", a.L.T("bk.cancel"), btnSecondary, t.ControlMD, t.Bg, false) {
			a.bk.open = ""
			a.backupDo(protocol.BackupVerb{Do: "cancel"})
		}
	})
}

// tileRowNow is the row under the place: on the text column, one height whatever it says.
func (a *App) tileRowNow(c *ui.Context, words func(), control func()) {
	t := a.T
	a.sep(c)
	ui.Row(c.Key("bk-now")).Gap(t.S3).Padding(t.S4, t.S5).MinHeight(76).AlignItems(ui.Center).Children(func() {
		a.tileCol(c, nil)
		a.wordsThenControl(c, words, control)
	})
}

// ---------- the passphrase, once ----------

func (a *App) backupPass(c *ui.Context, st backup.State, broke *protocol.BackupBroke) {
	t := a.T
	b := st.View.Backup
	home, _ := a.backupHome()
	written := func() { a.backupDo(protocol.BackupVerb{Do: "written"}) }
	_, lead, old := a.passSaid(b)
	// Nothing has changed yet: the way back to how it was.
	no := func() {
		if b.Fresh && a.backupBtn(c, st, "cancel", a.L.T("bk.cancel"), btnText, t.ControlMD, t.Bg, false) {
			a.backupDo(protocol.BackupVerb{Do: "cancel"})
		}
	}
	if b.Passphrase == "" {
		a.backupLead(c, "pass", lead)
		a.backupNotAnew(c, broke)
		a.moveGo(c, "", func() {
			if a.backupBtn(c, st, "new_passphrase", a.L.T("bk.pass.new"), btnPrimary, t.ControlMD, t.Bg, false) {
				a.backupAnew()
			}
			if a.backupBtn(c, st, "written", a.L.T("bk.pass.done"), btnText, t.ControlMD, t.Bg, false) {
				written()
			}
			no()
		})
		return
	}
	a.backupLead(c, "pass", lead)
	a.backupNotAnew(c, broke)
	a.moveCard(c, "bk-pass", true, func() {
		ui.Column(c.Key("pass")).Gap(t.S1).Children(func() {
			uiText(c, a.L.T("bk.pass.label")).FontSize(t.SM).FontWeight(700).TextColor(t.InkMuted).AccessHidden(true)
			a.codeToCopyAs(c, "bk-pass", a.L.T("bk.pass.label"), b.Passphrase, false, t.Surface)
		})
	})
	ui.Column(c.Key("bk-keep")).Gap(t.S2).Padding(t.S1, t.S5).Children(func() {
		uiText(c, keepClauses(a.L.T("bk.pass.lost"))).FontSize(t.SM).FontWeight(700).LineHeight(a.leading(1.5)).TextColor(t.Ink)
		uiText(c, keepClauses(a.bkT("bk.pass.keep", home))).FontSize(t.SM).LineHeight(a.leading(1.5)).TextColor(t.InkMuted)
		if old != "" {
			uiText(c, keepClauses(old)).FontSize(t.SM).LineHeight(a.leading(1.5)).TextColor(t.InkMuted)
		}
	})
	a.backupHereNote(c, b.Place)
	hint := a.L.T("bk.pass.hint")
	if b.Fresh { // two buttons leave it no room beside them
		hint = ""
	}
	a.moveGo(c, hint, func() {
		if a.backupBtn(c, st, "written", a.L.T("bk.pass.done"), btnPrimary, t.ControlMD, t.Bg, false) {
			written()
		}
		no()
	})
	if b.Fresh {
		uiText(c.Key("bk-hint"), keepClauses(a.L.T("bk.pass.hint"))).FontSize(t.SM).LineHeight(a.leading(1.5)).TextColor(t.InkMuted)
	}
}

// ---------- on ----------

func (a *App) backupStatus(c *ui.Context, st backup.State, broke *protocol.BackupBroke) {
	t := a.T
	b, v := &a.bk, st.View.Backup
	place := v.Place
	if place == nil {
		place = &protocol.BackupPlace{Kind: "folder", Name: a.L.T("bk.there")}
	}
	first, going, bad := v.At == "first", v.Going, v.Trouble
	failing := bad != nil && going == nil
	how := "bk.on.how"
	if first && !failing {
		how = "bk.first.how"
	}
	now := func(label string, kind btnKind) {
		if a.backupBtn(c, st, "now", label, kind, t.ControlSM, t.Surface, false) {
			a.backupDo(protocol.BackupVerb{Do: "now"})
		}
	}
	a.backupLead(c, "status", a.L.T(how))
	a.group(c, "bk-card", "", "", func() {
		a.placeHead(c, place.Kind, place.App, place.Name, place.Account)
		title, line := a.L.T("bk.last"), ""
		switch {
		case first && failing:
			title = a.L.T("bk.first.wait")
		case first:
			title, line = a.L.T("bk.first.now"), a.L.T("bk.first.soon")
		case going != nil:
			title = a.L.T("bk.going.title")
		case v.Last != nil:
			line = a.backupWhen(v.Last.At)
		}
		var control func()
		if !first && going == nil && !failing {
			control = func() { now(a.L.T("bk.do"), btnSecondary) }
		}
		a.tileRowNow(c, func() {
			if going == nil {
				uiText(c, title).FontSize(t.MD).FontWeight(700).LineHeight(a.leading(1.4))
				if line != "" {
					uiText(c, line).FontSize(t.SM).LineHeight(a.leading(1.5)).TextColor(t.InkMuted)
				}
				return
			}
			ui.Row(c.Key("bk-going")).Gap(t.S3).AlignItems(ui.Baseline).Children(func() {
				uiText(c, title).FontSize(t.MD).FontWeight(700).LineHeight(a.leading(1.4)).Grow(1).Basis(0).MinWidth(0)
				if going.Size > 0 { // else not counted yet
					uiText(c, a.bkT("bk.going", tidySize(going.Done), tidySize(going.Size))).FontSize(t.SM).LineHeight(a.leading(1.5)).TextColor(t.InkMuted).Shrink(0)
				}
			})
			ui.Column(c.Key("bk-bar")).Height(t.SM * a.leading(1.5)).Justify(ui.Center).Children(func() {
				f := 0.0
				if going.Size > 0 {
					f = going.Done / going.Size
				}
				a.progressWide(c, "backup", a.L.T("bk.progress"), f)
			})
		}, control)
		if failing {
			a.backupBad(c, st, bad, place, now)
		}
		if !first {
			for _, x := range a.flawsSaid(v.Flaws, place) {
				a.backupFlaw(c, x)
			}
		}
	})
	if place.Kind == "drive" && !failing {
		ui.Column(c.Key("bk-drive")).Padding(t.S1, t.S5).Children(func() {
			uiText(c, keepClauses(a.driveSaid(first, place.Name))).FontSize(t.SM).LineHeight(a.leading(1.5)).TextColor(t.InkMuted)
		})
	}
	a.backupNotAnew(c, broke)
	a.backupHereNote(c, place)
	a.group(c, "bk-acts", "", "", func() {
		if b.sure == "new" {
			keep, yes := a.confirmRowTitled(c, "bk-new", a.L.T("bk.new"), a.L.T("bk.new.ask"), a.L.T("bk.new.leak"), a.L.T("bk.new.keep"), a.L.T("bk.new.go"))
			if keep || yes {
				b.sure = ""
			}
			if yes {
				a.backupAnew()
			}
		} else if a.goRow(c, "bk-new", nil, a.L.T("bk.new"), []string{a.L.T("bk.new.line")}, false) {
			b.sure = "new"
		}
		if a.goRow(c, "bk-change", nil, a.L.T("bk.change"), []string{a.L.T("bk.change.line")}, false) {
			b.fresh = false
			a.backupOpen("places", 1)
		}
		if b.sure == "stop" {
			keep, yes := a.confirmRowTitled(c, "bk-stop", a.L.T("bk.stop"), a.bkT("bk.stop.ask", place.Name), "", a.L.T("bk.stop.keep"), a.L.T("bk.stop.go"))
			if keep || yes {
				b.sure = ""
			}
			if yes {
				b.open = ""
				a.backupDo(protocol.BackupVerb{Do: "stop"})
			}
		} else if a.goRow(c, "bk-stop", nil, a.L.T("bk.stop"), []string{a.bkT("bk.stop.line", place.Name)}, false) {
			b.sure = "stop"
		}
	})
	ui.Column(c.Key("bk-more")).Children(func() {
		ui.Row(c).Padding(0, t.S5).Children(func() { a.lendFold(c, "bk-what", a.L.T("bk.what"), &b.what) })
		if b.what {
			box := ui.Column(c.Key("in"))
			a.enter(c, box)
			box.Children(func() { a.backupWhat(c, place.At) })
		}
	})
}

// backupFlaw is one thing that isn't as it should be, under the last backup: a loss in the title's own weight, a
// file that can't be read as a quiet line.
func (a *App) backupFlaw(c *ui.Context, x flawSaid) {
	t := a.T
	ink, weight := t.Ink, 700
	if !x.loud {
		ink, weight = t.InkSoft, 500
	}
	open := map[string]*bool{"gone": &a.bk.names.gone, "lost": &a.bk.names.lost, "again": &a.bk.names.again, "skipped": &a.bk.names.skipped}[x.id]
	a.sep(c)
	foot := t.S4
	if x.names != nil && !*open {
		foot = t.S1 // the way to the names is tall enough to press; its own air is under it
	}
	ui.Row(c.Key("bk-flaw:"+x.id)).Gap(t.S3).Padding(t.S4, t.S5, foot, t.S5).AlignItems(ui.Center).Children(func() {
		a.tileCol(c, nil)
		a.wordsThenControl(c, func() {
			uiText(c, keepClauses(x.title)).FontSize(t.MD).FontWeight(weight).LineHeight(a.leading(1.4)).TextColor(ink)
			uiText(c, keepClauses(x.how)).FontSize(t.SM).LineHeight(a.leading(1.5)).TextColor(t.InkMuted)
			if x.names != nil {
				a.whichOnes(c, x.id, x.names, open)
			}
		}, nil)
	})
}

// whichOnes is the names behind one press.
func (a *App) whichOnes(c *ui.Context, key string, names []string, open *bool) {
	t := a.T
	a.lendFold(c, "bk-which:"+key, a.L.T("bk.flaw.which"), open)
	if !*open {
		return
	}
	box := ui.Column(c.Key("bk-names:" + key)).Gap(2)
	a.enter(c, box)
	box.Children(func() {
		for i, s := range names {
			uiText(c.Key(i), s).FontSize(t.SM).LineHeight(a.leading(1.5)).TextColor(t.InkMuted).Selectable()
		}
	})
}

// backupBad is what is in the way, under the last one that worked: quiet at first, in the failed ink after
// seven days.
func (a *App) backupBad(c *ui.Context, st backup.State, bad *protocol.BackupTrouble, place *protocol.BackupPlace, now func(string, btnKind)) {
	t := a.T
	why, ink := a.backupWhy(bad.Why, place, false), t.Ink
	if bad.Long {
		ink = t.Failed.Ink
	}
	a.sep(c)
	ui.Row(c.Key("bk-bad")).Gap(t.S3).Padding(t.S4, t.S5).AlignItems(ui.Center).Children(func() {
		a.tileCol(c, nil)
		a.wordsThenControl(c, func() {
			uiText(c, keepClauses(why.title)).FontSize(t.MD).FontWeight(700).LineHeight(a.leading(1.4)).TextColor(ink)
			for i, s := range []string{why.how, a.bkT("bk.since", a.backupWhenIn(bad.Since))} {
				uiText(c.Key(i), keepClauses(s)).FontSize(t.SM).LineHeight(a.leading(1.5)).TextColor(t.InkMuted)
			}
		}, func() {
			if bad.Why == "another" {
				a.besideBtn(c, st, t.Surface)
				return
			}
			// What only the form can put right: another key, or the region.
			if label := map[string]string{"key_refused": "bk.rekey", "region": "bk.reregion"}[bad.Why]; label != "" && place.Kind == "bucket" {
				if a.button(c, a.L.T(label), btnSecondary, t.ControlSM, t.Surface) {
					a.backupOpen("bucket", 1)
					a.bk.fresh, a.bk.form = false, placeForm{address: place.At, bucket: place.Name, asks: bad.Why == "region"}
				}
				return
			}
			now(a.L.T("bk.again"), btnSecondary)
		})
	})
}
