package views

import (
	"fmt"
	"image"
	"image/png"
	"os"
	"path/filepath"
	"testing"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/client"
	"github.com/wey-gu/ducter/apps/desktop/internal/hints"
	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// D815: 说一声就改. The same rules as apps/web/test/set-said.test.tsx: a setting said in the
// chat leaves one quiet line under the reply while the person hasn't spoken since; 撤销 sends
// setting_undo; a taken-back line says so alone; the look is this Mac's own tap; a chat app opens
// its row in Settings. Pictures, zh and en, light and dark:
//
//	DUCTER_SETSAID_SHOTS=/path/to/.shots/setting-by-talk/mac go test ./internal/views -run SetSaid

func setSaidConversation(t *testing.T, lang i18n.Lang) (*App, *[]any) {
	t.Helper()
	app, sent := iaApp(t, lang)
	app.Local = hints.Open(t.TempDir())
	app.Status = client.Connected
	pick := func(z, e string) string {
		if lang == i18n.ZH {
			return z
		}
		return e
	}
	f := settingsFrame()
	f.Settings.Quiet = &protocol.QuietHours{Start: "23:00", End: "08:00", TZ: "Asia/Shanghai"}
	app.Receive(f)
	app.Receive(protocol.ServerFrame{T: "events", Events: []protocol.LogEvent{
		d329Ev(1, "user", protocol.KindUserMsg, protocol.UserMsg{Text: pick("晚上 11 点到早上 8 点别吵我", "Don't ping me between 11pm and 8am.")}),
		d329Ev(2, "partner", protocol.KindSettingSaid, protocol.SettingSaid{ID: "quiet", Did: "set", ReplyTo: 1}),
		d329Ev(3, "partner", protocol.KindAIMsg, protocol.AIMsg{Text: pick("好，晚上 11 点到早上 8 点我不吵你，醒来一起告诉你。", "Got it: quiet from 11pm to 8am, and I'll tell you everything after."), ReplyTo: 1}),
		d329Ev(4, "user", protocol.KindUserMsg, protocol.UserMsg{Text: pick("换成深色吧，顺便把 Telegram 连上", "Switch to dark, and connect my Telegram too.")}),
		d329Ev(5, "partner", protocol.KindSettingSaid, protocol.SettingSaid{ID: "theme", Did: "device", To: "dark", ReplyTo: 4}),
		d329Ev(6, "partner", protocol.KindSettingSaid, protocol.SettingSaid{ID: "telegram", Did: "where", ReplyTo: 4}),
		d329Ev(7, "partner", protocol.KindAIMsg, protocol.AIMsg{Text: pick("深色每台设备各自设，点下面那行就换。Telegram 要用你自己的机器人密钥，得你在设置里连。", "Each device keeps its own look: tap the line below to switch this one. Telegram needs your own bot key, so that one's yours in Settings."), ReplyTo: 4}),
	}})
	return app, sent
}

// setSaidShot writes the window at 2x and a tight 2x crop of the lines under the reply, from
// anchor (the first line's words).
func setSaidShot(t *testing.T, tt *ui.Tester, name string, dark bool, lang i18n.Lang, anchor string) {
	t.Helper()
	dir := os.Getenv("DUCTER_SETSAID_SHOTS")
	if dir == "" {
		return
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	tt.SetScale(2)
	tt.Frame()
	tt.Frame()
	defer func() { tt.SetScale(1); tt.Frame() }()
	theme := map[bool]string{false: "light", true: "dark"}[dark]
	img := tt.Image()
	write := func(file string, m image.Image) {
		f, err := os.Create(filepath.Join(dir, file))
		if err != nil {
			t.Fatal(err)
		}
		defer f.Close()
		if err := png.Encode(f, m); err != nil {
			t.Fatal(err)
		}
	}
	write(fmt.Sprintf("mac-%s-%s-%s.png", name, theme, lang), img)
	r, ok := tt.Find(anchor)
	if !ok {
		t.Fatalf("%s: no %q to crop at", name, anchor)
	}
	b := img.Bounds()
	x0, x1 := max(0, int((r.X-24)*2)), min(b.Max.X, int((r.X+640)*2))
	y0, y1 := max(0, int((r.Y-24)*2)), min(b.Max.Y, int((r.Y+r.H+168)*2))
	write(fmt.Sprintf("mac-%s-%s-%s-lines-2x.png", name, theme, lang), img.SubImage(image.Rect(x0, y0, x1, y1)))
}

func TestSetSaidLines(t *testing.T) {
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		for _, dark := range []bool{false, true} {
			L := i18n.New(lang)
			app, sent := setSaidConversation(t, lang)
			// The first reply's line is no longer fresh (the person spoke at 4): only the second's show.
			tt := d329Tester(app, 1150, 760, dark)
			title := L.T("partner.quiet")
			if hasText(tt, L.T("setsaid.set", title)) {
				t.Fatalf("%s: a line after the person spoke: %q", lang, tt.Texts())
			}
			for _, w := range []string{L.T("setsaid.device", L.T("settings.look.mode")), L.T("setsaid.device.go.theme.dark"), L.T("setsaid.where", "Telegram"), L.T("setsaid.where.go")} {
				if !hasText(tt, w) {
					t.Fatalf("%s: no %q in %q", lang, w, tt.Texts())
				}
			}
			setSaidShot(t, tt, "device-where", dark, lang, L.T("setsaid.device", L.T("settings.look.mode")))

			// Fresh: the person's last words are the quiet-hours ask.
			app, sent = setSaidConversation(t, lang)
			app.S.LastUserSeq = 1
			app.S.SetLines = app.S.SetLines[:1]
			tt = d329Tester(app, 1150, 760, dark)
			for _, w := range []string{L.T("setsaid.set", title), L.T("setfind.range", "23:00", "08:00"), L.T("setsaid.undo")} {
				if !hasText(tt, w) {
					t.Fatalf("%s: no %q in %q", lang, w, tt.Texts())
				}
			}
			setSaidShot(t, tt, "set", dark, lang, L.T("setsaid.set", title))
			if err := tt.Click(L.T("setsaid.undo")); err != nil {
				t.Fatal(err)
			}
			if u, ok := lastSent[protocol.SettingUndo](*sent); !ok || u.T != "setting_undo" || u.Seq != 2 {
				t.Fatalf("%s: sent %#v", lang, *sent)
			}
			app.Receive(protocol.ServerFrame{T: "events", Events: []protocol.LogEvent{d329Ev(8, "user", protocol.KindSettingSaid, protocol.SettingSaid{ID: "quiet", Did: "undone", Of: 2, ReplyTo: 1})}})
			tt.Frame()
			if !hasText(tt, L.T("setsaid.undone", title)) || hasText(tt, L.T("setsaid.undo")) {
				t.Fatalf("%s: undone: %q", lang, tt.Texts())
			}
			setSaidShot(t, tt, "undone", dark, lang, L.T("setsaid.undone", title))
		}
	}
}

// D866: the interface language, an opened task's density and reading aloud, said
// from this Mac, change it as the lines arrive, once, each with Undo back to what this Mac had;
// said from another device, each line offers it on the tap. The web's twin is set-said.test.tsx.
func TestSetSaidOwnDevice(t *testing.T) {
	for _, start := range []i18n.Lang{i18n.ZH, i18n.EN} {
		for _, dark := range []bool{false, true} {
			other := map[i18n.Lang]string{i18n.ZH: "en", i18n.EN: "zh"}[start]
			app, sent := iaApp(t, start)
			app.Local = hints.Open(t.TempDir())
			app.SetInterfaceLanguage(string(start))
			app.Status = client.Connected
			words := map[i18n.Lang]string{i18n.ZH: "界面换成英文，紧凑一点，回答读给我听", i18n.EN: "Switch the app to Chinese, make it compact, and read your replies aloud"}[start]
			app.sendMessage(words)
			s, ok := lastSent[protocol.Send](*sent)
			if !ok || s.ClientID == "" {
				t.Fatalf("no send: %#v", *sent)
			}
			reply := map[i18n.Lang]string{i18n.ZH: "好，这台改成英文、紧凑，你用语音说的时候我念给你听。", i18n.EN: "Done: this Mac is in Chinese and compact now, and I'll read replies aloud when you talk."}[start]
			evs := []protocol.LogEvent{
				d329Ev(1, "user", protocol.KindUserMsg, protocol.UserMsg{Text: words, ClientID: s.ClientID}),
				d329Ev(2, "partner", protocol.KindSettingSaid, protocol.SettingSaid{ID: "uilang", Did: "device", To: other, ReplyTo: 1}),
				d329Ev(3, "partner", protocol.KindSettingSaid, protocol.SettingSaid{ID: "density", Did: "device", To: "compact", ReplyTo: 1}),
				d329Ev(4, "partner", protocol.KindSettingSaid, protocol.SettingSaid{ID: "readback", Did: "device", To: "on", ReplyTo: 1}),
				d329Ev(5, "partner", protocol.KindAIMsg, protocol.AIMsg{Text: reply, ReplyTo: 1}),
			}
			app.Receive(protocol.ServerFrame{T: "events", Events: evs})
			if app.Local.Lang() != other || string(app.L.Lang) != other || app.Local.Density() != "compact" || !app.Local.ReadBack() {
				t.Fatalf("%s: not changed here: lang %s/%s density %s readback %v", start, app.Local.Lang(), app.L.Lang, app.Local.Density(), app.Local.ReadBack())
			}
			L := app.L
			tt := d329Tester(app, 1150, 760, dark)
			for _, w := range []string{L.T("setsaid.device.here", L.T("settings.lang.title")), L.T("settings.lang." + other), L.T("setsaid.device.here", L.T("density.title")), L.T("density.compact"), L.T("setsaid.undo")} {
				if !hasText(tt, w) {
					t.Fatalf("%s: no %q in %q", start, w, tt.Texts())
				}
			}
			setSaidShot(t, tt, "own", dark, start, L.T("setsaid.device.here", L.T("settings.lang.title")))
			// Arriving again (a reconnect's replay) changes nothing twice.
			app.Local.SetDensity("comfortable")
			app.Receive(protocol.ServerFrame{T: "events", Events: evs})
			if app.Local.Density() != "comfortable" {
				t.Fatalf("%s: changed twice", start)
			}
			app.Local.SetDensity("compact")
			// Undo on the language line: this Mac's own language back.
			if err := tt.Click(L.T("setsaid.undo")); err != nil {
				t.Fatal(err)
			}
			tt.Frame()
			if app.Local.Lang() != string(start) {
				t.Fatalf("%s: undo left %s", start, app.Local.Lang())
			}
			tt.Frame()
			if !hasText(tt, app.L.T("setsaid.device.back", app.L.T("settings.lang.title"))) {
				t.Fatalf("%s: no back line in %q", start, tt.Texts())
			}
			setSaidShot(t, tt, "own-back", dark, start, app.L.T("setsaid.device.back", app.L.T("settings.lang.title")))

			// Said from another device: this Mac only offers it.
			app2, _ := iaApp(t, start)
			app2.Local = hints.Open(t.TempDir())
			app2.Status = client.Connected
			evs[0] = d329Ev(1, "user", protocol.KindUserMsg, protocol.UserMsg{Text: words, ClientID: "p1-otherpage-1"})
			app2.Receive(protocol.ServerFrame{T: "events", Events: evs})
			if app2.Local.Density() != "comfortable" || app2.Local.ReadBack() || app2.Local.Lang() != "auto" {
				t.Fatalf("%s: changed from another device's words", start)
			}
			L2 := app2.L
			tt2 := d329Tester(app2, 1150, 760, dark)
			for _, w := range []string{L2.T("setsaid.device", L2.T("density.title")), L2.T("setsaid.device.go.density.compact"), L2.T("setsaid.device.go.readback.on"), L2.T("setsaid.device.go.uilang." + other)} {
				if !hasText(tt2, w) {
					t.Fatalf("%s: no %q in %q", start, w, tt2.Texts())
				}
			}
			setSaidShot(t, tt2, "elsewhere", dark, start, L2.T("setsaid.device", L2.T("settings.lang.title")))
			if err := tt2.Click(L2.T("setsaid.device.go.density.compact")); err != nil {
				t.Fatal(err)
			}
			if app2.Local.Density() != "compact" {
				t.Fatalf("%s: the tap changed nothing", start)
			}
		}
	}
}

// D1073 (#782): a rule dropped because the person said so: one quiet line, each rule in its own
// words, Undo sends setting_undo; taken back, it says so alone.
func TestSetSaidRuleRemoved(t *testing.T) {
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		for _, dark := range []bool{false, true} {
			L := i18n.New(lang)
			pick := func(z, e string) string {
				if lang == i18n.ZH {
					return z
				}
				return e
			}
			app, sent := iaApp(t, lang)
			app.Local = hints.Open(t.TempDir())
			app.Status = client.Connected
			app.Receive(settingsFrame())
			rule := pick("后端的事 → Codex", "Backend work → Codex")
			app.Receive(protocol.ServerFrame{T: "events", Events: []protocol.LogEvent{
				d329Ev(1, "user", protocol.KindUserMsg, protocol.UserMsg{Text: pick("后端给 Codex 那条不要了，以后我自己挑", "Drop the rule that sends backend work to Codex; I'll pick myself.")}),
				d329Ev(2, "partner", protocol.KindSettingSaid, protocol.SettingSaid{ID: "rules", Did: "removed", ReplyTo: 1, Rules: []string{rule}}),
				d329Ev(3, "partner", protocol.KindAIMsg, protocol.AIMsg{Text: pick("好，后端的活以后不固定给 Codex 了，每次按情况挑。", "Done: backend work no longer goes to Codex by rule; I'll pick each time."), ReplyTo: 1}),
			}})
			tt := d329Tester(app, 1150, 760, dark)
			for _, w := range []string{L.T("setsaid.removed"), L.T("setsaid.rule", rule), L.T("setsaid.undo")} {
				if !hasText(tt, w) {
					t.Fatalf("%s: no %q in %q", lang, w, tt.Texts())
				}
			}
			setSaidShot(t, tt, "rule-removed", dark, lang, L.T("setsaid.removed"))
			if err := tt.Click(L.T("setsaid.undo")); err != nil {
				t.Fatal(err)
			}
			if u, ok := lastSent[protocol.SettingUndo](*sent); !ok || u.Seq != 2 {
				t.Fatalf("%s: sent %#v", lang, *sent)
			}
			app.Receive(protocol.ServerFrame{T: "events", Events: []protocol.LogEvent{d329Ev(4, "user", protocol.KindSettingSaid, protocol.SettingSaid{ID: "rules", Did: "undone", Of: 2, ReplyTo: 1, Rules: []string{rule}})}})
			tt.Frame()
			if !hasText(tt, L.T("setsaid.restored")) || hasText(tt, L.T("setsaid.undo")) {
				t.Fatalf("%s: undone: %q", lang, tt.Texts())
			}
			setSaidShot(t, tt, "rule-restored", dark, lang, L.T("setsaid.restored"))
		}
	}
}

// D1282: a permission kept on their words says the step and exactly how wide; Take back sends setting_undo.
func TestSetSaidKept(t *testing.T) {
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		for _, dark := range []bool{false, true} {
			for _, w := range []int{1000, 1400} {
				L := i18n.New(lang)
				pick := func(z, e string) string {
					if lang == i18n.ZH {
						return z
					}
					return e
				}
				app, sent := iaApp(t, lang)
				app.Local = hints.Open(t.TempDir())
				app.Status = client.Connected
				app.Receive(settingsFrame())
				app.Receive(protocol.ServerFrame{T: "events", Events: []protocol.LogEvent{
					d329Ev(1, "user", protocol.KindUserMsg, protocol.UserMsg{Text: pick("检查挂了你直接重跑；acme 的分支也直接推，都别再问我了", "Just rerun checks when they fail, and push acme's branches too. Stop asking me.")}),
					d329Ev(2, "partner", protocol.KindSettingSaid, protocol.SettingSaid{ID: "standing.kept", Did: "kept", ReplyTo: 1, Kept: &protocol.StandingView{ID: "st_1", Action: "ci_rerun"}}),
					d329Ev(3, "partner", protocol.KindSettingSaid, protocol.SettingSaid{ID: "standing.kept", Did: "kept", ReplyTo: 1, Kept: &protocol.StandingView{ID: "st_2", Action: "branch_push", Orgs: []string{"acme"}}}),
					d329Ev(4, "partner", protocol.KindAIMsg, protocol.AIMsg{Text: pick("好，检查挂了我直接重跑，acme 的分支我直接推。", "Will do: I'll rerun failed checks and push acme's branches myself."), ReplyTo: 1}),
				}})
				tt := d329Tester(app, w, 760, dark)
				step, where := app.standingWords(protocol.StandingView{Action: "ci_rerun"})
				if _, auto := app.standingWords(protocol.StandingView{Action: "branch_push", KeepID: "k1", KeepTitle: "Morning fixes"}); auto != L.T("standing.where.task", "Morning fixes") {
					t.Fatalf("an Auto's permission reads %q", auto)
				}
				_, owner := app.standingWords(protocol.StandingView{Action: "branch_push", Orgs: []string{"acme"}})
				for _, x := range []string{L.T("setsaid.kept", step), where, owner, L.T("standing.revoke")} {
					if x == "" || !hasText(tt, x) {
						t.Fatalf("%s %d: no %q in %q", lang, w, x, tt.Texts())
					}
				}
				setSaidShot(t, tt, fmt.Sprintf("kept-%d", w), dark, lang, L.T("setsaid.kept", step))
				if err := tt.Click(L.T("standing.revoke")); err != nil {
					t.Fatal(err)
				}
				if u, ok := lastSent[protocol.SettingUndo](*sent); !ok || (u.Seq != 2 && u.Seq != 3) {
					t.Fatalf("%s: sent %#v", lang, *sent)
				}
			}
		}
	}
}
