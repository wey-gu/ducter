package views

import (
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// D884: Feishu / Lark's card with the one extra permission line for
// groups (in the steps), and a Feishu group bound to an Auto's inbox (D856's
// line on Feishu's own card, in a group's words: its messages, not posts).
//
//	DUCTER_FEISHU_SHOTS=1 DUCTER_SHOTS_DIR=/Users/weyl/dev/ducter/.shots/feishu/group-after go test ./internal/views -run FeishuGroupShots

func feishuGroupApp(t *testing.T, lang i18n.Lang, dark bool, w, h int, state string) (*App, *ui.Tester, *[]any) {
	t.Helper()
	app, sent := iaApp(t, lang)
	app.Receive(settingsFrame())
	app.Backend = &fakeBackend{}
	at := time.Now().Add(-72 * time.Hour).UTC().Format(time.RFC3339)
	v := protocol.ChannelView{Kind: "feishu", State: "off", Domain: "feishu"}
	if state == "bound" {
		v = protocol.ChannelView{Kind: "feishu", State: "linked", Domain: "feishu", Bot: &protocol.ChannelBot{Name: "Ducter"}, Linked: &protocol.ChannelLinked{At: at}, Bound: []protocol.ChannelBound{{ID: "f1", Channel: "报销群", Auto: "报销核对"}}}
	}
	app.Receive(protocol.ServerFrame{T: "channels", Channels: []protocol.ChannelView{v, {Kind: "telegram", State: "off"}, {Kind: "slack", State: "off"}, {Kind: "wechat", State: "off"}}})
	app.openTab(TabChats)
	tt := ui.NewTesterWith(app.View, w, h, ui.TesterOptions{Preferences: ui.Preferences{ReduceMotion: true}, Dark: dark})
	tt.SetTitleBar(ui.TitleBar{Height: ChromeH, Left: 78})
	tt.Frame()
	if state == "steps" {
		app.chats.open["feishu"] = true
	}
	for i := 0; i < 4; i++ {
		tt.Frame()
	}
	return app, tt, sent
}

func TestFeishuGroupStepsAndBoundLine(t *testing.T) {
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		L := i18n.New(lang)
		_, tt, _ := feishuGroupApp(t, lang, false, 1400, 1800, "steps")
		for _, s := range append([]string{L.T("chats.fs.step2.group"), L.T("chats.fs.group.add")}, feishuGroupScopes...) {
			if !hasText(tt, s) {
				t.Errorf("%s: the steps miss %q", lang, s)
			}
		}
		_, tt, sent := feishuGroupApp(t, lang, false, 1400, 1200, "bound")
		line := L.T("chats.fs.bound", "报销群", "报销核对")
		if !hasText(tt, line) {
			t.Errorf("%s: no bound line %q", lang, line)
		}
		if hasText(tt, L.T("chats.sl.bound", "报销群", "报销核对")) {
			t.Errorf("%s: a Feishu group said in Slack's words", lang)
		}
		if err := tt.Click(L.T("chats.sl.unbind")); err != nil {
			t.Fatalf("%s: %v", lang, err)
		}
		tt.Frame()
		found := false
		for _, m := range *sent {
			if r, ok := m.(protocol.ChannelUnbindReq); ok && r.Kind == "feishu" && r.ID == "f1" {
				found = true
			}
		}
		if !found {
			t.Errorf("%s: Unbind sent nothing for the Feishu group", lang)
		}
	}
}

func TestFeishuGroupShots(t *testing.T) {
	if os.Getenv("DUCTER_FEISHU_SHOTS") == "" {
		t.Skip("DUCTER_FEISHU_SHOTS not set")
	}
	dir := shotsDir(t)
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		for _, mode := range []string{"light", "dark"} {
			for _, w := range []int{1000, 1400} {
				for _, state := range []string{"steps", "bound"} {
					_, tt, _ := feishuGroupApp(t, lang, mode == "dark", w, 1800, state)
					save(t, dir, fmt.Sprintf("mac-%d-%s-%s-%s.png", w, lang, mode, state), tt)
				}
			}
		}
	}
}
