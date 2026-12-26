package views

import (
	"encoding/json"
	"fmt"
	"testing"
	"time"

	"github.com/wey-gu/ducter/apps/desktop/internal/client"
	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/lastscreen"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// D1172: the Mac opened on an empty conversation, the stock figure and no tasks until the home
// answered (the author, 2026-12-26). The first frame is the last screen.
func TestFirstFrameIsTheLastScreen(t *testing.T) {
	dir := t.TempDir()
	home := func() string { return "home" }
	at := time.Now().Add(-time.Hour).UTC().Format(time.RFC3339)
	frame := func(js string) (raw []byte, f protocol.ServerFrame) {
		f, err := protocol.DecodeServerFrame([]byte(js))
		if err != nil {
			t.Fatal(err)
		}
		return []byte(js), f
	}
	said := func(seq int, words string) string {
		return fmt.Sprintf(`{"t":"events","events":[{"seq":%d,"ts":%q,"persona":"default","stream":"channel","origin":"user","kind":"user_msg","body":{"text":%q}}]}`, seq, at, words)
	}
	onHand, _ := json.Marshal(map[string]any{"t": "on_hand", "onHand": map[string]any{"tasks": []any{protocol.TaskCard{TaskID: "t1", Persona: "default", Title: "修好同步", Harness: "codex", Attention: protocol.Working, Residency: "hot", OpenedAt: at, UpdatedAt: at}}}})
	k := lastscreen.Open(dir, home)
	for _, js := range []string{`{"t":"welcome","persona":"default","personaName":"豆豆","headSeq":5}`, said(4, "明天的分享帮我准备一下"), string(onHand)} {
		k.Take(frame(js))
	}
	k.Flush()

	app, sent, tt := newTaskApp(t, i18n.ZH)
	app.S.Reset()
	app.Status, app.Failed = client.Connecting, false
	app.LastScreen = lastscreen.Open(dir, home)
	app.RestoreScreen()
	*sent = nil
	tt.SetSize(1000, 800)
	tt.Frame()
	tt.Frame()
	saidShot(t, tt, "first-frame")
	for _, w := range []string{"明天的分享帮我准备一下", "豆豆"} {
		if !hasText(tt, w) {
			t.Errorf("the first frame lacks %q: %q", w, tt.Texts())
		}
	}
	if app.S.Welcomed || app.S.Cursor != 4 {
		t.Errorf("welcomed %v, cursor %d: the hello asks for what is newer", app.S.Welcomed, app.S.Cursor)
	}
	if len(*sent) != 0 {
		t.Errorf("sent before a welcome: %v", *sent)
	}

	// No home yet: what was there stays, never the first run's page.
	app.Linked(client.Disconnected, nil)
	tt.Frame()
	if !hasText(tt, "明天的分享帮我准备一下") {
		t.Errorf("gone when the home doesn't answer: %q", tt.Texts())
	}

	// What came meanwhile is new, after the replay.
	app.Linked(client.Connected, nil)
	_, w := frame(`{"t":"welcome","persona":"default","personaName":"豆豆","headSeq":7}`)
	app.Receive(w)
	tt.Frame()
	if app.fl.opened {
		t.Error("the place was settled before the replay")
	}
	_, e := frame(said(7, "再加一页数据"))
	app.Receive(e)
	_, o := frame(string(onHand))
	app.Receive(o)
	tt.Frame()
	if !app.fl.opened || app.fromKept || !hasText(tt, "再加一页数据") {
		t.Errorf("after the replay: opened %v, kept %v, %q", app.fl.opened, app.fromKept, tt.Texts())
	}
}
