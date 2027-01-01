package views

import (
	"image"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/client"
	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// D1302: the card of a push that a task with outside words asks for carries
// 这个任务以后都直接做 / Always for this task beside Go, with one line that
// says exactly what it lets go; Without asking lists it by that task's name.
//
//	DUCTER_D1302_SHOTS=$PWD/../../.shots/github-go go test ./internal/views -run TestD1302
func TestD1302OneTaskGoesOn(t *testing.T) {
	noRelayWait(t)
	dir := os.Getenv("DUCTER_D1302_SHOTS")
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		L := i18n.New(lang)
		app, sent := iaApp(t, lang)
		app.Status = client.Connected
		now := time.Now().UTC().Format(time.RFC3339Nano)
		title, q, goLabel := "修复导出丢行", "导出丢行修好了，测试通过。开 PR 吗？\n\n会推到 acme/widget 的 fix/export 分支。", "开草稿 PR"
		if lang == i18n.EN {
			title, q, goLabel = "Fix the export that drops rows", "The export keeps every row now and the tests pass. Open the PR?\n\nIt goes to acme/widget, branch fix/export.", "Open a draft PR"
		}
		app.Receive(protocol.ServerFrame{T: "events", Events: []protocol.LogEvent{
			protocol.NewEvent(1, now, "default", protocol.TaskStream("t1"), protocol.OriginPartner, protocol.KindTaskOpen, protocol.TaskOpen{TaskID: "t1", Title: title, Harness: "codex", Place: protocol.Place{Kind: "repo", Device: "local", RepoPath: "/Users/demo/dev/widget", Branch: "fix/export"}}),
			protocol.NewEvent(2, now, "default", "channel", protocol.OriginSystem, protocol.KindDecision, protocol.Decision{DecisionID: "d1", TaskID: "t1", Question: q, GoLabel: goLabel, DefaultOption: "hold", Untrusted: &protocol.DecisionUntrusted{From: []string{"account"}, Step: "pr_open"}, Always: &protocol.AlwaysAsk{Action: "pr_open", Where: []string{"acme/widget"}, Task: true}}),
		}})
		tt := ui.NewTesterWith(app.View, 1150, 900, ui.TesterOptions{Preferences: ui.Preferences{ReduceMotion: true}})
		tt.SetTitleBar(ui.TitleBar{Height: ChromeH, Left: 78})
		frames := func() {
			for i := 0; i < 4; i++ {
				tt.Frame()
				tt.Advance(200 * time.Millisecond)
			}
		}
		frames()
		all := strings.Join(tt.Texts(), " ")
		for _, want := range []string{goLabel, L.T("always.task"), autospace(L.T("always.task.does"))} {
			if !strings.Contains(all, want) {
				t.Fatalf("%s: no %q on the card: %q", lang, want, all)
			}
		}
		if strings.Contains(all, L.T("always.do")) {
			t.Fatalf("%s: the card offers the general permission", lang)
		}
		if dir != "" {
			_ = os.MkdirAll(dir, 0o755)
			for _, mode := range []string{"light", "dark"} {
				app.Local.SetAppearance(mode)
				tt.SetScale(2)
				frames()
				d596Write(t, dir, "mac-card-1150-"+string(lang)+"-"+mode+"-2x", tt.Image())
				tt.SetScale(1)
			}
			app.Local.SetAppearance("system")
			frames()
		}
		n := len(*sent)
		if err := tt.Click(L.T("always.task")); err != nil {
			t.Fatalf("%s: %v", lang, err)
		}
		tt.Frame()
		got := false
		for _, f := range (*sent)[n:] {
			if d, ok := f.(protocol.Decide); ok && d.DecisionID == "d1" && d.Option == "go" && d.Always {
				got = true
			}
		}
		if !got {
			t.Fatalf("%s: the tap sent no decide with always: %#v", lang, (*sent)[n:])
		}
		app.Receive(protocol.ServerFrame{T: "events", Events: []protocol.LogEvent{
			protocol.NewEvent(3, now, "default", "channel", protocol.OriginUser, protocol.KindDecisionResolved, protocol.DecisionResolved{DecisionID: "d1", Option: "go", By: "user", Always: true}),
		}})
		frames()
		if all := strings.Join(tt.Texts(), " "); !strings.Contains(all, autospace(L.T("always.task.after"))) {
			t.Fatalf("%s: the answered card doesn't say what the tap kept: %q", lang, all)
		}
	}
}

func TestD1302WithoutAskingNamesTheTask(t *testing.T) {
	dir := os.Getenv("DUCTER_D1302_SHOTS")
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		L := i18n.New(lang)
		var two d322Case
		for _, k := range d322Cases() {
			if k.name == "two-agents" {
				two = k
			}
		}
		app, _ := d322App(t, lang, two)
		tt := ui.NewTesterWith(app.View, 1150, 4200, ui.TesterOptions{Preferences: ui.Preferences{ReduceMotion: true}})
		frames := func() {
			for i := 0; i < 3; i++ {
				tt.Frame()
				tt.Advance(200 * time.Millisecond)
			}
		}
		frames()
		title := "修复导出丢行"
		if lang == i18n.EN {
			title = "Fix the export that drops rows"
		}
		app.Receive(protocol.ServerFrame{T: "rules", StandingList: []protocol.StandingView{{ID: "st_own", Action: "pr_open", Orgs: []string{"acme/widget"}, TaskID: "t1", TaskTitle: title, Card: "d1", Text: L.T("always.task"), By: "tap", CreatedAt: time.Now().UTC().Format(time.RFC3339)}}})
		frames()
		if err := tt.Click(L.T("partner.trust.title")); err != nil {
			t.Fatalf("%s: %v", lang, err)
		}
		frames()
		for _, want := range []string{L.T("standing.own_work"), L.T("standing.where.task", title), L.T("standing.tapped", L.T("always.task"))} {
			if !hasText(tt, want) {
				t.Fatalf("%s: no %q in %q", lang, want, tt.Texts())
			}
		}
		if hasText(tt, L.T("standing.pr_open")) {
			t.Fatalf("%s: one task's own reads as the general permission", lang)
		}
		if dir != "" {
			tt.SetScale(2)
			frames()
			r, _ := tt.Find(L.T("standing.title"))
			d596Write(t, dir, "mac-without-asking-1150-"+string(lang)+"-2x", tt.Image().SubImage(image.Rect(0, int((r.Y-60)*2), 1150*2, int((r.Y+170)*2))))
			tt.SetScale(1)
		}
	}
}
