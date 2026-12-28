package views

// D1218 (#972): Use it for tasks in a computer's card is about that agent on that computer; in the
// partner's list it is every computer's, and says where when it is only some of them. With one
// computer, nothing differs. With DUCTER_SHOTS_DIR set, the shots go there (mac-percomputer-*).

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

func perComputerDevices() []protocol.DeviceView {
	agents := func() []protocol.DeviceHarness {
		return []protocol.DeviceHarness{
			{Harness: "claude-code", Installed: true, LoggedIn: true, CanBePartner: true, Billing: "plan", Version: "2.1.90", How: "npm"},
			{Harness: "codex", Installed: true, LoggedIn: true, CanBePartner: true, Billing: "plan", Version: "0.99.0", How: "npm"},
		}
	}
	return []protocol.DeviceView{
		{ID: "local", Name: "hel", Kind: "server", Home: true, State: protocol.DeviceAwake, Platform: "linux-x64", Harnesses: agents()},
		{ID: "dev_mac", Name: "MacBook", Kind: "laptop", State: protocol.DeviceAwake, Platform: "darwin-arm64", Harnesses: agents()},
		{ID: "dev_mini", Name: "Mac mini", Kind: "mini", State: protocol.DeviceAwake, Platform: "darwin-arm64", Harnesses: agents()},
	}
}

func perComputerApp(t *testing.T, lang i18n.Lang, w, h int, dark bool, devs []protocol.DeviceView) (*App, *ui.Tester, *[]any) {
	t.Helper()
	app, sent := iaApp(t, lang)
	app.Status = 1 // client.Connected
	app.OpenPartner()
	f := settingsFrame()
	f.Settings.Brain = &protocol.Brain{Harness: "claude-code"}
	app.Receive(f)
	app.Receive(protocol.ServerFrame{T: "devices", Devices: devs})
	app.Receive(protocol.ServerFrame{T: "first_screen", First: &protocol.FirstScreen{Visit: "returning"}})
	app.Local.SetAppearance(map[bool]string{false: "light", true: "dark"}[dark])
	t.Cleanup(func() { app.Local.SetAppearance("system") })
	tt := ui.NewTesterWith(app.View, w, h, ui.TesterOptions{Preferences: ui.Preferences{ReduceMotion: true}})
	tt.SetTitleBar(ui.TitleBar{Height: ChromeH, Left: 78})
	tt.SetDark(dark)
	return app, tt, sent
}

func lastTasksPatch(sent *[]any) string {
	for i := len(*sent) - 1; i >= 0; i-- {
		if s, ok := (*sent)[i].(protocol.SettingsSet); ok {
			b, _ := json.Marshal(s.Patch.TaskAccounts)
			return string(b)
		}
	}
	return ""
}

func settleFrames(tt *ui.Tester) {
	for i := 0; i < 4; i++ {
		tt.Frame()
		tt.Advance(300 * time.Millisecond)
	}
}

func tapSwitch(t *testing.T, tt *ui.Tester, label string) {
	t.Helper()
	sw, ok := tt.AccessByRole(ui.RoleSwitch, label)
	if !ok {
		t.Fatalf("no switch %q: %q", label, tt.Texts())
	}
	tt.ClickAt(sw.Bounds.X+sw.Bounds.W/2, sw.Bounds.Y+sw.Bounds.H/2)
	settleFrames(tt)
}

func openCoin(app *App, tt *ui.Tester, dev, harness string) {
	app.OpenDevices()
	app.devState().sel = dev
	app.devState().card.sheet.coin = coinKey(dev, harness)
	settleFrames(tt)
}

func TestUseItForTasksPerComputer(t *testing.T) {
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		for _, w := range []int{760, 1000, 1400} {
			for _, dark := range []bool{false, true} {
				at := itoa(int64(w)) + "-" + map[bool]string{false: "light", true: "dark"}[dark] + "-" + string(lang)
				app, tt, sent := perComputerApp(t, lang, w, 1500, dark, perComputerDevices())
				L := app.L
				openCoin(app, tt, "dev_mac", "claude-code")
				webTasksShot(t, tt, "mac-percomputer-card-on-"+at)
				tapSwitch(t, tt, L.T("loadout.acct.tasks.here", "MacBook"))
				if got := lastTasksPatch(sent); got != `{"claude-code":{"on":{"dev_mac":false}}}` {
					t.Errorf("%s: the card sent %s", at, got)
				}
				if !hasText(tt, L.T("loadout.acct.tasks.here.off")) {
					t.Errorf("%s: off there, and nothing says what that means: %q", at, tt.Texts())
				}
				webTasksShot(t, tt, "mac-percomputer-card-off-"+at)
				openCoin(app, tt, "dev_mac", "codex")
				tapSwitch(t, tt, L.T("loadout.acct.tasks.here", "MacBook"))
				if !hasText(tt, L.T("loadout.acct.tasks.here.none")) {
					t.Errorf("%s: no agent left there, unsaid: %q", at, tt.Texts())
				}
				webTasksShot(t, tt, "mac-percomputer-card-none-"+at)
				// The other computers keep it.
				openCoin(app, tt, "local", "claude-code")
				if sw, ok := tt.AccessByRole(ui.RoleSwitch, L.T("loadout.acct.tasks.here", "hel")); !ok || hasText(tt, L.T("loadout.acct.tasks.here.off")) {
					t.Errorf("%s: hel's own switch went off too: %+v", at, sw)
				}

				// The partner's list: on, with where it isn't; its switch is every computer's.
				app.OpenPartner()
				app.lo.tasksOpen = true
				settleFrames(tt)
				if want := L.T("loadout.acct.tasks.not", "MacBook"); strings.Count(strings.Join(tt.Texts(), "\n"), want) != 2 {
					t.Errorf("%s: the list doesn't say %q for both: %q", at, want, tt.Texts())
				}
				webTasksShot(t, tt, "mac-percomputer-list-"+at)
				tapSwitch(t, tt, L.T("loadout.acct.tasks")+", Claude Code")
				if got := lastTasksPatch(sent); got != `{"claude-code":{"enabled":false,"everywhere":true}}` {
					t.Errorf("%s: the list sent %s", at, got)
				}
				tapSwitch(t, tt, L.T("loadout.acct.tasks")+", Claude Code")
				if !hasText(tt, L.T("said.tasks.on.all", "Claude Code")) {
					t.Errorf("%s: turning it on everywhere isn't said so: %q", at, tt.Texts())
				}
				if ta := app.S.Settings.TaskAccounts["claude-code"]; !ta.Can("dev_mac") {
					t.Errorf("%s: on for every computer left %+v", at, ta)
				}
			}
		}
	}
}

func TestUseItForTasksOnlySome(t *testing.T) {
	app, tt, _ := perComputerApp(t, i18n.EN, 1000, 1500, false, perComputerDevices())
	app.S.Settings.TaskAccounts = map[string]protocol.TaskAccount{"claude-code": {Enabled: false, On: map[string]bool{"dev_mini": true}}}
	app.lo.tasksOpen = true
	settleFrames(tt)
	if !hasText(tt, "Only works on Mac mini") {
		t.Errorf("no Only works on Mac mini: %q", tt.Texts())
	}
}

// One computer, or a home that keeps one switch for all: today's label and today's meaning.
func TestUseItForTasksAsBefore(t *testing.T) {
	app, tt, sent := perComputerApp(t, i18n.EN, 1000, 1500, false, perComputerDevices()[:1])
	openCoin(app, tt, "local", "codex")
	tapSwitch(t, tt, "Use it for tasks")
	if got := lastTasksPatch(sent); got != `{"codex":{"on":{"local":false}}}` {
		t.Errorf("one computer sent %s", got)
	}
	if hasText(tt, app.L.T("loadout.acct.tasks.here.off")) {
		t.Errorf("one computer says more than before: %q", tt.Texts())
	}

	app, tt, sent = perComputerApp(t, i18n.EN, 1000, 1500, false, perComputerDevices())
	app.homeSaid, app.homeCan = true, []string{"terminal", "line_quotes"}
	openCoin(app, tt, "dev_mac", "codex")
	tapSwitch(t, tt, "Use it for tasks")
	if got := lastTasksPatch(sent); got != `{"codex":{"enabled":false}}` {
		t.Errorf("to an older home the card sent %s", got)
	}
}
