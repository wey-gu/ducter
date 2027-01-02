package views

import (
	"image"
	"image/png"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// TestLightShots draws the main places of the busy home, light and dark, for
// comparing two builds of the app pixel by pixel:
//
//	DUCTER_SHOTS_DIR=<dir> go test ./internal/views -run TestLightShots
func TestLightShots(t *testing.T) {
	dir := os.Getenv("DUCTER_SHOTS_DIR")
	if dir == "" {
		t.Skip("DUCTER_SHOTS_DIR=<dir> to write the shots")
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	h := newBusyHome(t, true)
	h.tt.SetScale(2)
	w := h.working(4)
	for i := range 30 {
		for _, id := range w {
			h.step(id, i)
		}
	}
	for _, dark := range []bool{false, true} {
		h.tt.SetDark(dark)
		for _, p := range h.places(w) {
			p.open()
			for range 8 {
				h.tt.Frame()
				h.tt.Advance(time.Second)
			}
			name := p.name + "-light.png"
			if dark {
				name = p.name + "-dark.png"
			}
			f, err := os.Create(filepath.Join(dir, name))
			if err != nil {
				t.Fatal(err)
			}
			err = png.Encode(f, image.Image(h.tt.Image()))
			f.Close()
			if err != nil {
				t.Fatal(err)
			}
		}
	}
}

type busyPlace struct {
	name string
	open func()
}

// places are the main screens of the busy home.
func (h *busyHome) places(w []string) []busyPlace {
	a := h.app
	list := func(on bool) func() {
		return func() { a.Local.SetBoardLand(!on); a.goTasks() }
	}
	return []busyPlace{
		{"conversation", func() { a.Route = RouteConversation }},
		{"conversation-back", func() { a.Route = RouteConversation; a.list.ScrollTo(248, ui.Start) }},
		{"viewer", func() {
			a.OpenViewerFrom("conv", busyPic(119), ui.Rect{}, []protocol.MediaRef{{ID: busyPic(114), K: "k", Type: "image/jpeg", W: 2880, H: 1800}, {ID: busyPic(119), K: "k", Type: "image/jpeg", W: 2880, H: 1800}})
		}},
		{"task", func() { a.med().viewer = nil; a.OpenTask(w[0]) }},
		{"land", list(false)},
		{"list", list(true)},
		{"devices", func() { a.OpenDevices() }},
		{"settings", func() { a.OpenSettings() }},
	}
}
