package views

import (
	"fmt"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/client"
	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// D1156: 从 1Password 用 / Use from 1Password on the Mac: connecting it, a
// refused token, its row and its sign-ins, and the sign-in card that says why
// 1Password didn't fill it.

const opInstallLine = "brew install 1password-cli"

func opFrame(lang i18n.Lang, v protocol.OnePasswordView, signins int) protocol.ServerFrame {
	f := savedFrameFor(lang)
	v.Page, v.Install = "https://www.1password.dev/cli/get-started", opInstallLine
	f.OnePassword = &v
	names := [][3]string{{"GitHub", "github.com", "wey-gu"}, {"ANA Mileage Club", "ana.co.jp", "4312 887 210"}, {"Hetzner", "accounts.hetzner.com", "ops@example.com"}, {"Cloudflare", "dash.cloudflare.com", "ops@example.com"}}
	for i := range signins {
		n := names[i%len(names)]
		f.SavedItems = append(f.SavedItems, protocol.SavedView{ID: fmt.Sprint("op", i), Handle: "signin:" + n[1], Kind: "signin", Label: n[0], Site: n[1], Username: n[2], In: "onepassword", AddedAt: "2026-12-25T00:00:00Z"})
	}
	return f
}

// opFirst is the first sign-in that stays in 1Password.
func opFirst(f *protocol.ServerFrame) *protocol.SavedView {
	for i := range f.SavedItems {
		if f.SavedItems[i].In != "" {
			return &f.SavedItems[i]
		}
	}
	return nil
}

var opOn = protocol.OnePasswordView{On: true, Op: true, Vaults: []string{"Ducter"}, Count: 4, NoSite: 1}

func opApp(t *testing.T, lang i18n.Lang, w, h int, f protocol.ServerFrame, dark bool) (*App, *[]any, *ui.Tester) {
	app, sent := iaApp(t, lang)
	app.Status = client.Connected
	if f.OnePassword.On {
		f.OnePassword.LookedAt = app.Now().Add(-5 * time.Minute).UTC().Format(time.RFC3339)
	}
	app.Receive(f)
	app.openTab(TabAutofill)
	prefs := ui.Preferences{ReduceMotion: true}
	tt := ui.NewTesterWith(app.View, w, h, ui.TesterOptions{Preferences: prefs})
	tt.SetTitleBar(ui.TitleBar{Height: ChromeH, Left: 78})
	tt.SetDark(dark)
	tt.Frame()
	tt.Frame()
	return app, sent, tt
}

func TestOnePasswordConnects(t *testing.T) {
	app, sent, tt := opApp(t, i18n.EN, 1280, 1900, opFrame(i18n.EN, protocol.OnePasswordView{Op: true}, 0), false)
	if err := tt.Click("Connect 1Password"); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	// Connect with nothing pasted says so; nothing goes.
	if err := tt.Click("Connect"); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	if !hasText(tt, "Paste the token") {
		t.Fatalf("an empty Connect said nothing: %q", tt.Texts())
	}
	const token = "ops_fake-token-for-tests"
	app.af.opToken = "  " + token + "\n"
	tt.Frame()
	if err := tt.Click("Connect"); err != nil {
		t.Fatal(err)
	}
	p, ok := lastSent[protocol.SavedOnePassword](*sent)
	if !ok || p.Do != "connect" || p.Token != token {
		t.Fatalf("Connect sent %#v", p)
	}
	tt.Frame()
	if !hasText(tt, "Asking 1Password…") {
		t.Errorf("the wait isn't said: %q", tt.Texts())
	}
	if strings.Contains(fmt.Sprint(tt.Texts()), token) {
		t.Error("the token is drawn")
	}
	// Refused: under the field, and it can be sent again.
	no := opFrame(i18n.EN, protocol.OnePasswordView{Op: true}, 0)
	no.Reason, no.Code = "invalid", "op_token"
	app.Receive(no)
	tt.Frame()
	if !hasText(tt, app.L.T("af.err.op_token")) {
		t.Errorf("a refused token isn't said: %q", tt.Texts())
	}
	if err := tt.Click("Connect"); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	if !hasText(tt, "Asking 1Password…") || hasText(tt, app.L.T("af.err.op_token")) {
		t.Errorf("a second try still shows the first answer: %q", tt.Texts())
	}
	// Connected: the form goes with the token, the row and the pointers stand.
	yes := opFrame(i18n.EN, opOn, 4)
	yes.OK = true
	app.Receive(yes)
	tt.Frame()
	tt.Frame()
	if app.af.opToken != "" || app.af.editing != "" {
		t.Error("the token stayed in the app after it was kept")
	}
	for _, want := range []string{"1Password is connected", "Vault Ducter. Sign-ins tasks can use: 4", "In 1Password", "ANA Mileage Club", "Got it: I'll get these sign-ins from 1Password when I need them."} {
		if !hasText(tt, want) {
			t.Errorf("missing %q in %q", want, tt.Texts())
		}
	}
	// One of them isn't edited here.
	if err := tt.Click("GitHub"); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	if !hasText(tt, "Its password is in 1Password. Change it or delete it there.") || hasText(tt, "Call it") {
		t.Errorf("a sign-in in 1Password opened a form: %q", tt.Texts())
	}
}

func TestOnePasswordStates(t *testing.T) {
	// No op: the one line, and nothing to paste yet.
	_, sent, tt := opApp(t, i18n.EN, 1280, 1900, opFrame(i18n.EN, protocol.OnePasswordView{}, 0), false)
	_ = tt.Click("Connect 1Password")
	tt.Frame()
	if !hasText(tt, opInstallLine) || hasText(tt, "Service account token") {
		t.Fatalf("without op: %q", tt.Texts())
	}
	if err := tt.Click("It's installed, check again"); err != nil {
		t.Fatal(err)
	}
	if p, ok := lastSent[protocol.SavedOnePassword](*sent); !ok || p.Do != "look" {
		t.Fatalf("check again sent %#v", *sent)
	}
	// Each problem in words, never its code.
	for _, p := range []string{"token", "not_installed", "unsafe_op", "old", "moved_op", "unreachable", "slow", "limit", "failed"} {
		v := opOn
		v.Problem = p
		app, _, tt := opApp(t, i18n.EN, 1280, 1900, opFrame(i18n.EN, v, 1), false)
		if w := app.opProblem(p); strings.Contains(w, "%!") || strings.HasPrefix(w, "af.") || !hasText(tt, w) {
			t.Errorf("%s: %q not in %q", p, w, tt.Texts())
		}
	}
	// A big vault folds; a home before D1156 draws no group.
	_, _, tt = opApp(t, i18n.EN, 1280, 2400, opFrame(i18n.EN, opOn, 20), false)
	if !hasText(tt, "More in 1Password: 14") {
		t.Errorf("20 sign-ins didn't fold: %q", tt.Texts())
	}
	_, _, tt = autofillApp(t, i18n.EN, 1500)
	if hasText(tt, "Use from 1Password") {
		t.Error("the group is drawn for an older home")
	}
}

// Experimental, and said so; Check it says in words how far it got, with the
// result to copy; another op is used only on the person's word.
func TestOnePasswordChecked(t *testing.T) {
	const report = "Ducter 0.1.0, linux x64\nop: 2.31.0\nresult: ok"
	on := opOn
	on.OpPath, on.Check = "/usr/bin/op", &protocol.OpCheck{OK: true, Version: "2.31.0", Report: report}
	app, sent, tt := opApp(t, i18n.EN, 1280, 1900, opFrame(i18n.EN, on, 4), false)
	if !hasText(tt, "Use from 1Password") {
		t.Errorf("not marked experimental: %q", tt.Texts())
	}
	click := func(label string) {
		t.Helper()
		if err := tt.Click(label); err != nil {
			t.Fatal(err)
		}
		tt.Frame()
	}
	click("1Password is connected")
	for _, want := range []string{app.L.T("af.op.check.ok", "2.31.0", "5 min ago"), app.L.T("af.op.honest", app.opHome())} {
		if !hasText(tt, want) {
			t.Errorf("missing %q in %q", want, tt.Texts())
		}
	}
	if hasText(tt, report) {
		t.Error("the result is out before it's asked for")
	}
	click("See the result")
	if !hasText(tt, report) || !hasText(tt, "op in use: /usr/bin/op") || !hasText(tt, app.L.T("af.op.report.why")) {
		t.Errorf("the result: %q", tt.Texts())
	}
	click("Check it")
	if p, ok := lastSent[protocol.SavedOnePassword](*sent); !ok || p.Do != "look" {
		t.Fatalf("Check it sent %#v", *sent)
	}
	// The link drops before the answer: the wait ends and says so.
	app.Linked(client.Disconnected, nil)
	tt.Frame()
	if !hasText(tt, app.L.T("af.err.lost")) || hasText(tt, "Checking…") {
		t.Errorf("a dropped check still waits: %q", tt.Texts())
	}

	moved := opOn
	moved.Problem, moved.FoundOp = "moved_op", "/opt/op"
	_, sent, tt = opApp(t, i18n.EN, 1280, 1900, opFrame(i18n.EN, moved, 4), false)
	click("1Password")
	if !hasText(tt, "op found now: /opt/op") {
		t.Errorf("the op found isn't shown: %q", tt.Texts())
	}
	click("Use this one")
	if p, ok := lastSent[protocol.SavedOnePassword](*sent); !ok || p.Do != "use" || p.Path != "/opt/op" {
		t.Fatalf("Use this one sent %#v", *sent)
	}
}

// An op another account can change isn't "not installed", and a user name that
// isn't shown says so.
func TestOnePasswordUnsafeOpAndNoUser(t *testing.T) {
	app, _, tt := opApp(t, i18n.EN, 1280, 1900, opFrame(i18n.EN, protocol.OnePasswordView{UnsafeOp: "/srv/tools/op"}, 0), false)
	_ = tt.Click("Connect 1Password")
	tt.Frame()
	if !hasText(tt, app.L.T("af.op.p.unsafe_op", app.opHome())) || !hasText(tt, "op not used: /srv/tools/op") || hasText(tt, app.L.T("af.op.step.op", app.opHome())) {
		t.Errorf("an unsafe op reads %q", tt.Texts())
	}
	f := opFrame(i18n.EN, opOn, 1)
	f.SavedItems[len(f.SavedItems)-1].Username = ""
	_, _, tt = opApp(t, i18n.EN, 1280, 1900, f, false)
	if !hasText(tt, "User name not shown") {
		t.Errorf("a sign-in with no user name says nothing: %q", tt.Texts())
	}
}

func TestOnePasswordConnectDropped(t *testing.T) {
	app, _, tt := opApp(t, i18n.EN, 1280, 1900, opFrame(i18n.EN, protocol.OnePasswordView{Op: true}, 0), false)
	_ = tt.Click("Connect 1Password")
	app.af.opToken = "ops_fake-token-for-tests"
	tt.Frame()
	_ = tt.Click("Connect")
	tt.Frame()
	app.Linked(client.Disconnected, nil)
	tt.Frame()
	if hasText(tt, "Asking 1Password…") || !hasText(tt, app.L.T("af.err.lost")) {
		t.Errorf("a connect whose link dropped still waits: %q", tt.Texts())
	}
}

func opCard(t *testing.T, lang i18n.Lang, why string, dark bool, w int) (*App, *[]any, *ui.Tester) {
	app, sent := iaApp(t, lang)
	app.Status = client.Connected
	title, ask, ack := "Star the repo", "Star wey-gu/ducter on GitHub for me", "On it."
	if lang == i18n.ZH {
		title, ask, ack = "给仓库点星", "帮我在 GitHub 上给 wey-gu/ducter 点个星", "好，我去点。"
	}
	d := protocol.Decision{DecisionID: "d1", TaskID: "t1", Question: "Sign in to github.com in Ducter's browser", GoLabel: "Signed in", DefaultOption: "go", SignIn: &protocol.SignInAsk{Site: "github.com", URL: "https://github.com/login", OnePassword: why}}
	app.Receive(protocol.ServerFrame{T: "events", Events: []protocol.LogEvent{
		chEv(1, protocol.OriginUser, protocol.KindUserMsg, protocol.UserMsg{Text: ask}),
		chEv(2, protocol.OriginPartner, protocol.KindAck, protocol.Ack{JobID: "j1", Text: ack, ReplyTo: 1}),
		ev(protocol.TaskStream("t1"), protocol.KindTaskOpen, protocol.TaskOpen{TaskID: "t1", Title: title, Harness: "codex", Place: protocol.Place{Kind: "browser", Device: "local", Profile: "default"}}),
		chEv(3, protocol.OriginSystem, protocol.KindDecision, d),
		chEv(4, protocol.OriginPartner, protocol.KindAIMsg, protocol.AIMsg{Text: "github.com", DecisionID: "d1"}),
	}})
	prefs := ui.Preferences{ReduceMotion: true}
	tt := ui.NewTesterWith(app.View, w, 760, ui.TesterOptions{Preferences: prefs})
	tt.SetTitleBar(ui.TitleBar{Height: ChromeH, Left: 78})
	tt.SetDark(dark)
	tt.Frame()
	tt.Frame()
	return app, sent, tt
}

func TestSignInCardSaysWhyNotOnePassword(t *testing.T) {
	for _, why := range []string{"token", "not_installed", "old", "moved_op", "unreachable", "slow", "limit", "failed", "moved", "none", "no_password", "no_code"} {
		app, sent, tt := opCard(t, i18n.EN, why, false, 1280)
		words := app.L.T("signin.op." + why)
		if strings.HasPrefix(words, "signin.") || !strings.Contains(strings.Join(tt.Texts(), "\n"), words) {
			t.Fatalf("%s: %q not in %q", why, words, tt.Texts())
		}
		if !hasText(tt, "Sign in") { // the live view, as ever
			t.Errorf("%s: no way in: %q", why, tt.Texts())
		}
		if err := tt.Click("Try 1Password again"); err != nil {
			t.Fatal(err)
		}
		if p, ok := lastSent[protocol.Decide](*sent); !ok || p.Option != "reply" || p.Text != "Try 1Password again" {
			t.Errorf("%s: sent %#v", why, *sent)
		}
		tt.Frame()
		if !hasText(tt, "Trying 1Password again") {
			t.Errorf("%s: answered, it says %q", why, tt.Texts())
		}
	}
	// An ordinary sign-in card is as it was.
	_, _, tt := opCard(t, i18n.EN, "", false, 1280)
	if hasText(tt, "Try 1Password again") {
		t.Error("1Password on a card that never was about it")
	}
}

// #895: an item with two websites showed only its name, so the second looked missing.
func TestOnePasswordItemSaysItsWebsites(t *testing.T) {
	f := opFrame(i18n.EN, opOn, 2)
	x := opFirst(&f)
	x.Sites = []string{"github.com", "ghe.example.com"}
	app, _, tt := opApp(t, i18n.EN, 1000, 1150, f, false)
	app.af.editing = "signin:" + x.ID
	tt.Frame()
	tt.Frame()
	for _, w := range []string{app.L.T("af.op.item.sites"), "github.com", "ghe.example.com"} {
		if !hasText(tt, w) {
			t.Errorf("the opened item doesn't say %q", w)
		}
	}
}

// DUCTER_OP_SHOTS=<dir> go test ./internal/views -run OnePasswordShots
func TestOnePasswordShots(t *testing.T) {
	dir := os.Getenv("DUCTER_OP_SHOTS")
	if dir == "" {
		t.Skip("DUCTER_OP_SHOTS not set")
	}
	_ = os.MkdirAll(dir, 0o755)
	save := func(name string, tt *ui.Tester) {
		tt.Advance(time.Second)
		tt.Frame()
		f, err := os.Create(filepath.Join(dir, name+".png"))
		if err != nil {
			t.Fatal(err)
		}
		_ = png.Encode(f, tt.Image())
		f.Close()
	}
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		for _, dark := range []bool{false, true} {
			for _, w := range []int{1000, 1400} {
				mode := map[bool]string{false: "light", true: "dark"}[dark]
				at := func(state string) string { return fmt.Sprintf("mac-%s-%d-%s-%s", state, w, lang, mode) }
				panel := func(state string, v protocol.OnePasswordView, n int, then func(*App, *protocol.ServerFrame)) {
					f := opFrame(lang, v, n)
					app, _, tt := opApp(t, lang, w, 1150, f, dark)
					if then != nil {
						then(app, app.S.Saved)
						tt.Frame()
						tt.Frame()
					}
					save(at(state), tt)
				}
				open := func(a *App, _ *protocol.ServerFrame) { a.opEdit() }
				panel("empty", protocol.OnePasswordView{Op: true}, 0, nil)
				panel("noop", protocol.OnePasswordView{}, 0, open)
				panel("form", protocol.OnePasswordView{Op: true}, 0, open)
				panel("form-connecting", protocol.OnePasswordView{Op: true}, 0, func(a *App, _ *protocol.ServerFrame) {
					a.opEdit()
					a.af.opToken, a.af.sentAt = "ops_x", a.Now()
				})
				panel("form-refused", protocol.OnePasswordView{Op: true}, 0, func(a *App, f *protocol.ServerFrame) {
					a.opEdit()
					a.af.opToken, a.af.sentAt = "ops_x", a.Now()
					f.Reason, f.Code = "invalid", "op_token"
				})
				// An op too old is found when a token is pasted.
				panel("form-old", protocol.OnePasswordView{Op: true}, 0, func(a *App, f *protocol.ServerFrame) {
					a.opEdit()
					a.af.opToken, a.af.sentAt = "ops_x", a.Now()
					f.Reason, f.Code = "invalid", "op_old"
				})
				panel("connected", opOn, 4, nil)
				rep := "Ducter 0.1.287, linux x64, home server\nop: 2.31.0\nvaults: 1\nsign-ins: 4 with a website, 1 without\nresult: ok"
				seen := opOn
				seen.OpPath, seen.Check = "/usr/bin/op", &protocol.OpCheck{OK: true, Version: "2.31.0", Report: rep}
				panel("connected-open", seen, 4, open)
				panel("connected-result", seen, 4, func(a *App, f *protocol.ServerFrame) { open(a, f); a.af.opReport = true })
				panel("connected-lost", seen, 4, func(a *App, f *protocol.ServerFrame) { open(a, f); a.af.lost = true })
				bad := opOn
				bad.Problem, bad.OpPath, bad.Check = "token", "/usr/bin/op", &protocol.OpCheck{Stopped: "vaults", Report: rep}
				panel("stopped", bad, 4, open)
				panel("unsafe", protocol.OnePasswordView{UnsafeOp: "/srv/tools/op"}, 0, open)
				gone := opOn
				gone.Problem, gone.FoundOp = "moved_op", "/opt/1password/op"
				panel("problem-moved_op", gone, 4, open)
				panel("many", opOn, 20, nil)
				panel("item", opOn, 4, func(a *App, f *protocol.ServerFrame) {
					x := opFirst(f)
					x.Sites = []string{"github.com", "github-enterprise.example.com", "gist.example.org"}
					a.af.editing = "signin:" + x.ID
				})
				for _, p := range []string{"token", "not_installed", "unreachable", "slow", "limit", "failed"} {
					v := opOn
					v.Problem = p
					v.Op = p != "not_installed"
					panel("problem-"+p, v, 2, open)
				}
				for _, why := range []string{"token", "not_installed", "old", "moved_op", "unreachable", "slow", "limit", "failed", "moved", "none", "no_password", "no_code"} {
					_, _, tt := opCard(t, lang, why, dark, w)
					save(at("card-"+why), tt)
				}
			}
		}
	}
}
