package views

// A busy home, made up, at the real sizes (D1317): about thirty things on the
// board and the map, a conversation of hundreds of messages with pictures, and
// a dozen tasks at work whose every step reaches this window. The budgets in
// light_test.go are counted on it.

import (
	"bytes"
	"encoding/json"
	"fmt"
	"image"
	"image/jpeg"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/client"
	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/media"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// busyHands is only where pictures come from.
type busyHands struct {
	MediaHands
	home media.Home
}

func (h busyHands) Home() media.Home { return h.home }

type busyHome struct {
	t    testing.TB
	app  *App
	tt   *ui.Tester
	sent *[]any
	seq  int64
	now  time.Time
	hand *protocol.OnHand
	got  atomic.Int64 // pictures fetched
}

func busyLand(t testing.TB) (protocol.LandView, map[string]string) {
	t.Helper()
	b, err := os.ReadFile("../land/testdata/scenes.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases []struct {
		Name   string
		Land   protocol.LandView
		States map[string]string
	}
	if err := json.Unmarshal(b, &cases); err != nil {
		t.Fatal(err)
	}
	for _, c := range cases {
		if c.Name == "an ordinary day" {
			return c.Land, c.States
		}
	}
	t.Fatal("no such land")
	return protocol.LandView{}, nil
}

// newBusyHome is the app on that home, its frames decoded from JSON as they come.
func newBusyHome(t *testing.T, land bool) *busyHome {
	t.Helper()
	app, sent := iaApp(t, i18n.EN)
	app.Status, app.LocaleFixed = client.Connected, true
	h := &busyHome{t: t, app: app, sent: sent, now: time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC)}
	shot := sync.OnceValue(func() []byte {
		m := image.NewRGBA(image.Rect(0, 0, 2880, 1800)) // a whole laptop screen; what a task shows has no thumb
		for i := range m.Pix {
			m.Pix[i] = byte(i / 977)
			if i%4 == 3 {
				m.Pix[i] = 255
			}
		}
		var b bytes.Buffer
		_ = jpeg.Encode(&b, m, nil)
		return b.Bytes()
	})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/app/land/") {
			http.StripPrefix("/app/land/", http.FileServer(http.Dir("../../../web/static/land"))).ServeHTTP(w, r)
			return
		}
		h.got.Add(1)
		_, _ = w.Write(shot())
	}))
	t.Cleanup(srv.Close)
	app.URL = strings.Replace(srv.URL, "http", "ws", 1) + "/ws"
	app.Media = busyHands{home: media.Home{Base: srv.URL + "/"}}
	h.frame(map[string]any{"t": "welcome", "can": []string{"land", "terminal", "line_quotes"}, "persona": "default", "personaName": "Ducter", "headSeq": 0})
	h.talk(400)
	view, states := busyLand(t)
	h.board(view, states)
	app.Local.SetBoardLand(land)
	app.oh.sb.hidden = false
	app.Now = func() time.Time { return h.now }
	h.tt = ui.NewTesterWith(app.View, 1280, 860, ui.TesterOptions{Now: h.now})
	return h
}

// frame gives the app one frame as the socket does: encoded, decoded, received.
func (h *busyHome) frame(f any) {
	h.t.Helper()
	data, err := json.Marshal(f)
	if err != nil {
		h.t.Fatal(err)
	}
	g, err := protocol.DecodeServerFrame(data)
	if err != nil {
		h.t.Fatal(err)
	}
	h.app.Receive(g)
}

func (h *busyHome) event(stream string, origin protocol.Origin, kind string, body map[string]any) protocol.LogEvent {
	h.seq++
	h.now = h.now.Add(2 * time.Second)
	return protocol.NewEvent(h.seq, h.now.Format("2006-01-02T15:04:05.000Z"), "default", stream, origin, kind, body)
}

func busyPic(i int) string { return fmt.Sprintf("%064x", 0xa0000+i) }

// talk is n messages of the conversation, a picture in every tenth.
func (h *busyHome) talk(n int) {
	var evs []protocol.LogEvent
	for i := range n / 2 {
		evs = append(evs, h.event("channel", protocol.OriginUser, protocol.KindUserMsg, map[string]any{
			"text": fmt.Sprintf("Message %d: how far is the review of the lantern shop's checkout, and does the %d o'clock run still fail?", i, i%12+1), "clientId": fmt.Sprint("c", i)}))
		body := map[string]any{"text": fmt.Sprintf("Answer %d. The review is **done** and two things are left:\n\n- the total rounds twice when a coupon is used\n- `bun test packages/shop` fails on the %d o'clock run since yesterday\n\nI asked the task to fix both, and I come back when CI is green.", i, i%12+1), "replyTo": h.seq}
		if i%5 == 4 {
			id := busyPic(i)
			body["media"] = []map[string]any{{"id": id, "key": "k", "name": fmt.Sprintf("screen-%d.jpg", i), "type": "image/jpeg", "bytes": 400000, "w": 2880, "h": 1800}}
		}
		evs = append(evs, h.event("channel", protocol.OriginPartner, protocol.KindAIMsg, body))
	}
	h.frame(map[string]any{"t": "events", "events": evs})
}

func (h *busyHome) board(view protocol.LandView, states map[string]string) {
	o := &protocol.OnHand{Land: &view, Things: &protocol.Things{}}
	for i, s := range view.Seats {
		st := states[s.ID]
		name := fmt.Sprintf("Lantern shop: the checkout total, part %d", i+1)
		card := protocol.TaskCard{TaskID: s.ID, Persona: "default", Title: name + ", rounding and the coupon", Name: name, Thing: s.ID, Project: "lantern", ProjectKey: "k", ProjectName: "lantern",
			Place: protocol.Place{Kind: "repo"}, Harness: "claude-code", Model: "claude-opus-5-5", Attention: protocol.Working, Residency: protocol.Hot,
			OpenedAt: h.now.Add(-time.Duration(i) * time.Hour).Format(time.RFC3339), UpdatedAt: h.now.Format(time.RFC3339),
			BodyReason: strings.Repeat("It knows this repository and has room left today. ", 4)}
		card.LastReport = &protocol.Report{TaskID: s.ID, State: "progress", Summary: strings.Repeat("The total is computed once now, and the coupon's test passes on both computers. ", 8)}
		if st == "done" {
			card.Attention = protocol.Done
		}
		o.Tasks = append(o.Tasks, card)
		v := protocol.ThingView{ID: s.ID, Persona: "default", Main: s.ID, Name: name, Tasks: []string{s.ID}, State: st, AskedAt: card.OpenedAt}
		if st == "needs_you" {
			v.Asks = []protocol.ThingAsk{{TaskID: s.ID, Short: "Round up or down?"}}
		}
		for _, p := range view.Places {
			if p.At[0] == s.At[0] && s.At[1] >= p.At[1] && s.At[1] < p.At[1]+p.Rows {
				v.Place = &protocol.ThingPlace{Kind: p.Kind, ID: p.ID, Name: p.Name}
			}
		}
		o.Things.List = append(o.Things.List, v)
	}
	h.hand = o
	h.frame(map[string]any{"t": "on_hand", "onHand": o})
}

// step is one step of a task at work, its output as long as they are.
func (h *busyHome) step(task string, i int) {
	h.frame(map[string]any{"t": "events", "events": []protocol.LogEvent{h.event("task:"+task, protocol.OriginTask, protocol.KindTaskEvent, map[string]any{
		"taskId": task, "role": "tool", "tool": map[string]any{"name": "Bash", "input": map[string]any{"command": fmt.Sprintf("bun test packages/shop/test/f%d.test.ts", i)}, "output": longOut(i, 4096), "ok": true}})}})
}

// working are the tasks at work elsewhere.
func (h *busyHome) working(n int) []string {
	var ids []string
	for i := range h.hand.Tasks {
		if len(ids) < n {
			ids = append(ids, h.hand.Tasks[i].TaskID)
		}
	}
	return ids
}
