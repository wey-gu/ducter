package views

import (
	"bytes"
	"encoding/json"
	"fmt"
	"image"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// The window's budgets on a busy home (D1317): what it holds after a
// collection, what a rebuild allocates, and which frames draw at all. All
// counted, none timed.

func heldNow() int64 {
	runtime.GC()
	runtime.GC()
	var m runtime.MemStats
	runtime.ReadMemStats(&m)
	return int64(m.HeapAlloc)
}

func TestPicturesAreHeldAtTheSizeTheyAreDrawn(t *testing.T) {
	h := newBusyHome(t, false)
	h.tt.Frame()
	was := heldNow()
	for i := 399; i >= 0; i -= 3 { // past all forty of them
		h.app.list.ScrollTo(i, ui.Start)
		h.tt.Frame()
	}
	if n := h.got.Load(); n < 40 {
		t.Fatalf("%d pictures were fetched: the walk no longer passes them", n)
	}
	m := h.app.med()
	sum := 0
	for id, p := range m.tiles {
		if p.bmp == nil {
			continue
		}
		if w, hh := p.bmp.Size(); w > 1440 || hh > 900 {
			t.Errorf("%s is held at %d × %d for a tile of at most 440 points", id[56:], w, hh)
		}
		sum += p.cost
	}
	if sum > tilesHeld {
		t.Errorf("%d MB of tiles are held, the bound is %d", sum>>20, tilesHeld>>20)
	}
	if len(m.pics) != 0 {
		t.Errorf("%d whole pictures are held with no viewer open", len(m.pics))
	}
	// Forty whole ones were 1,090 MB.
	if got := (heldNow() - was) >> 20; got > 160 {
		t.Errorf("the walk past forty pictures left %d MB held", got)
	}

	// The viewer holds the one shown and its neighbours, and nothing once it is closed.
	var refs []protocol.MediaRef
	for _, i := range []int{104, 109, 114, 119, 124} {
		refs = append(refs, protocol.MediaRef{ID: busyPic(i), K: "k", Type: "image/jpeg", W: 2880, H: 1800})
	}
	h.app.openPictures(refs, refs[0].ID, ui.Rect{})
	for range len(refs) {
		h.tt.Frame()
		h.tt.Advance(time.Second)
		if n := len(m.pics); n < 2 || n > 3 {
			t.Fatalf("the viewer holds %d whole pictures", n)
		}
		if p := m.pics[refs[m.viewer.i].ID]; p == nil || p.bmp == nil {
			t.Fatal("the picture shown isn't whole")
		} else if w, _ := p.bmp.Size(); w != 2880 {
			t.Fatalf("the picture shown is %d wide", w)
		}
		m.viewer.step(1)
	}
	m.viewer = nil
	h.tt.Frame()
	h.tt.Frame()
	if len(m.pics) != 0 {
		t.Errorf("%d whole pictures stay after the viewer closed", len(m.pics))
	}
}

func TestATileLetGoComesBackWithoutFadingIn(t *testing.T) {
	h := newBusyHome(t, false)
	a := h.app
	ref := protocol.MediaRef{ID: busyPic(4), K: "k", Type: "image/jpeg", W: 2880, H: 1800}
	a.frames = 10
	p := a.tilePicture(&ref, 440, 275)
	if p.bmp == nil || p.at.IsZero() {
		t.Fatal("its first time it fades in")
	}
	a.med().tiles[ref.ID].cost = tilesHeld + 1
	a.boundTiles()
	if p.bmp == nil {
		t.Fatal("one on screen was let go")
	}
	a.frames = 20
	a.boundTiles()
	if p.bmp != nil {
		t.Fatal("past the bound it stays")
	}
	if p = a.tilePicture(&ref, 440, 275); p.bmp == nil || !p.at.IsZero() {
		t.Fatal("it should be there again, at once")
	}
}

// A tile made of the halved picture draws the same pixels as the whole one.
func TestATileDrawsTheWholePicturesPixels(t *testing.T) {
	for _, size := range []image.Point{{2880, 1800}, {1170, 2532}, {641, 400}, {3001, 1999}} {
		src := image.NewRGBA(image.Rectangle{Max: size})
		for i := range src.Pix {
			src.Pix[i] = byte(i*7 + i/size.X*13)
			if i%4 == 3 {
				src.Pix[i] = 255
			}
		}
		for _, box := range []image.Point{{440, 275}, {220, 220}, {44, 44}} {
			k := halvings(size.X, size.Y, float32(box.X), float32(box.Y))
			draw := func(img image.Image) []byte {
				bmp := ui.NewBitmap(img)
				tt := ui.NewTester(func(c *ui.Context) {
					ui.Image(c, bmp).Size(float32(box.X), float32(box.Y)).Fit(ui.Cover)
				}, box.X, box.Y)
				tt.SetScale(2)
				return tt.Image().Pix
			}
			whole, tile := draw(src), draw(halved(src, k))
			most := 0
			for i := range whole {
				most = max(most, int(whole[i])-int(tile[i]), int(tile[i])-int(whole[i]))
			}
			even := size.X%(1<<k) == 0 && size.Y%(1<<k) == 0
			if even && !bytes.Equal(whole, tile) {
				t.Errorf("%v in %v, halved %d times: pixels differ by up to %d", size, box, k, most)
			}
		}
	}
	if k := halvings(2880, 1800, 440, 275); k != 1 {
		t.Errorf("a laptop's screen in the widest tile is halved %d times", k)
	}
	if k := halvings(720, 450, 440, 275); k != 0 {
		t.Errorf("a thumb in the widest tile is halved %d times", k)
	}
}

func TestStepsOfTasksNotOpenAreHeldOnceAndBounded(t *testing.T) {
	h := newBusyHome(t, false)
	w := h.working(12)
	was := heldNow()
	for i := range 1200 {
		for _, id := range w {
			h.step(id, i)
		}
	}
	for _, id := range w {
		task := h.app.S.Task(id)
		if n := len(task.Events); n < winRest || n > winRest+winRest/4 {
			t.Errorf("%d events are held of a task nobody opened", n)
		}
		if task.Events[0].Body != nil {
			t.Error("a step is held as its JSON beside what it says")
		}
		if got := heldOf(task); len(got) != 400 {
			t.Errorf("its rows read %d steps", len(got))
		}
	}
	// 14,400 steps of 4 KB were 137 MB; 12 × 500 of them, once, are 25.
	if got := (heldNow() - was) >> 20; got > 60 {
		t.Errorf("the steps of tasks nobody opened hold %d MB", got)
	}

	// The tasks opened last keep their window, and only they keep their transcript built.
	for _, id := range w[:6] {
		h.app.OpenTask(id)
		h.tt.Frame()
	}
	if got := h.app.tpage; len(got.lately) != openedKept || len(got.memos) != openedKept || got.lately[0] != w[5] {
		t.Errorf("%d tasks keep their window and %d their transcript", len(got.lately), len(got.memos))
	}
	if h.app.restOf(w[0]) != winRest || h.app.restOf(w[3]) != winCap {
		t.Error("the one opened longest ago keeps as much as the newest")
	}
}

// Everything that reads a step gets what its JSON said.
func TestAStepReadsTheSameWithoutItsJSON(t *testing.T) {
	ev := protocol.NewEvent(7, "2026-12-01T10:00:00.000Z", "default", "task:t1", protocol.OriginTask, protocol.KindTaskEvent,
		map[string]any{"taskId": "t1", "role": "system", "text": "x", "raw": map[string]any{"kind": "context", "contextTokens": 12}})
	var whole, kept protocol.TaskEvent
	if err := ev.Decode(&whole); err != nil {
		t.Fatal(err)
	}
	body, err := ev.Typed()
	if err != nil {
		t.Fatal(err)
	}
	ev.KeepTyped(body)
	if ev.Body != nil {
		t.Fatal("its JSON stays")
	}
	if err := ev.Decode(&kept); err != nil {
		t.Fatal(err)
	}
	a, _ := json.Marshal(whole)
	b, _ := json.Marshal(kept)
	if !bytes.Equal(a, b) {
		t.Fatalf("%s\n%s", a, b)
	}
	var part struct{ Role string }
	if ev.Decode(&part) != nil || part.Role != "system" {
		t.Fatalf("a part of it reads %q", part.Role)
	}
}

func (h *busyHome) stepFrame(task string, i int) protocol.ServerFrame {
	return protocol.ServerFrame{T: "events", Events: []protocol.LogEvent{h.event("task:"+task, protocol.OriginTask, protocol.KindTaskEvent, map[string]any{
		"taskId": task, "role": "tool", "tool": map[string]any{"name": "Bash", "input": map[string]any{"command": fmt.Sprint("bun test f", i)}, "output": "ok", "ok": true}})}}
}

func TestStepsElsewhereAreDrawnTogether(t *testing.T) {
	h := newBusyHome(t, false)
	w := h.working(3)
	now := h.now
	h.app.Now = func() time.Time { return now }
	h.app.Route = RouteConversation
	h.tt.Frame()
	now = now.Add(stepsEvery)
	if wait := h.app.Take(h.stepFrame(w[0], 0)); wait != 0 {
		t.Fatalf("with nothing drawn for a second, a step waits %v", wait)
	}
	h.app.Drew()
	draws, waits := 0, 0
	for i := range 100 { // ten seconds of ten steps a second
		now = now.Add(100 * time.Millisecond)
		switch wait := h.app.Take(h.stepFrame(w[i%3], i)); {
		case wait == 0:
			draws++
			h.app.Drew()
		case wait > stepsEvery:
			t.Fatalf("a step waits %v", wait)
		case wait > 0:
			waits++
		}
	}
	if draws > 10 || waits > 10 || waits == 0 {
		t.Errorf("a hundred steps in ten seconds drew %d times and waited %d times", draws, waits)
	}
	if !h.app.Owed() {
		now = now.Add(time.Millisecond)
		h.app.Take(h.stepFrame(w[0], 200))
	}
	h.tt.Frame()
	if h.app.Owed() {
		t.Error("a window that was drawn since still owes it")
	}

	// What the person looks at is never late.
	h.app.Take(h.stepFrame(w[0], 201))
	h.app.OpenTask(w[1])
	if wait := h.app.Take(h.stepFrame(w[1], 202)); wait != 0 {
		t.Errorf("a step of the open task waits %v", wait)
	}
	f := h.stepFrame(w[0], 203)
	f.Events = append(f.Events, h.event("channel", protocol.OriginPartner, protocol.KindAIMsg, map[string]any{"text": "Done."}))
	if wait := h.app.Take(f); wait != 0 {
		t.Errorf("the partner's words wait %v for steps that came with them", wait)
	}
	if s := h.app.Weight(); !strings.Contains(s, "only steps of tasks not open: 103,") {
		t.Errorf("the counts:\n%s", s)
	}
}

// A window drawn only when Take says so ends as one drawn for every frame.
func TestWhatIsDrawnTogetherIsWhatWasDrawnApart(t *testing.T) {
	last := [2]*image.RGBA{}
	for k, every := range []bool{true, false} {
		h := newBusyHome(t, false)
		h.app.goTasks()
		h.tt.Frame()
		w := h.working(6)
		drawn := 0
		for i := range 90 {
			if h.app.Take(h.stepFrame(w[i%6], i)) == 0 || every {
				drawn++
				h.tt.Frame()
			}
		}
		if !every && drawn > 90 {
			t.Errorf("%d draws", drawn)
		}
		h.tt.Frame()
		h.tt.Advance(3 * time.Second)
		h.tt.Frame()
		last[k] = h.tt.Image()
	}
	if !bytes.Equal(last[0].Pix, last[1].Pix) {
		t.Error("the two windows differ")
	}
}

func TestTheSameBoardDrawsNothing(t *testing.T) {
	h := newBusyHome(t, false)
	h.tt.Frame()
	built := h.app.frames
	if wait := h.app.Take(protocol.ServerFrame{T: protocol.OnHandSame}); wait >= 0 {
		t.Errorf("a board that is the same is drawn in %v", wait)
	}
	if h.app.frames != built {
		t.Error("it was built")
	}
	// But what was moved here ahead of the home's word is settled by it.
	h.app.ahead = []aheadOp{{acked: true, at: h.now}}
	if wait := h.app.Take(protocol.ServerFrame{T: protocol.OnHandSame}); wait != 0 || len(h.app.ahead) != 0 {
		t.Errorf("a move the home took waits %v, %d left", wait, len(h.app.ahead))
	}
}

func TestARebuildAllocatesLittleAndMakesNoWordsAgain(t *testing.T) {
	h := newBusyHome(t, true)
	// No idle motion: one build for one frame asked.
	h.tt = ui.NewTesterWith(h.app.View, 1280, 860, ui.TesterOptions{Now: h.now, Preferences: ui.Preferences{ReduceMotion: true}})
	w := h.working(4)
	for i := range 40 {
		for _, id := range w {
			h.step(id, i)
		}
	}
	// About a third over what each took when this was written; a place that
	// needs more says why here.
	budget := map[string]uint64{"conversation": 500, "conversation-back": 550, "task": 1800, "land": 2600, "list": 2700, "devices": 250, "settings": 600}
	for _, p := range h.places(w) {
		p.open()
		for range 6 {
			h.tt.Frame()
			h.tt.Advance(time.Second)
		}
		most, ok := budget[p.name]
		if !ok {
			continue
		}
		words := func() int { return autospaced.made + mdSpaced.made + kept4.made + shortTitles.made + plain.made }
		made, built := words(), h.app.frames
		var a, b runtime.MemStats
		runtime.ReadMemStats(&a)
		for range 20 {
			h.tt.Frame()
		}
		runtime.ReadMemStats(&b)
		if n := h.app.frames - built; n != 20 {
			t.Errorf("%s: twenty frames built it %d times", p.name, n)
		}
		if got := (b.Mallocs - a.Mallocs) / 20; got > most {
			t.Errorf("%s: a rebuild with nothing new allocates %d times, its budget is %d", p.name, got, most)
		}
		if n := words() - made; n != 0 {
			t.Errorf("%s: %d texts were made ready again for words already shown", p.name, n)
		}
		// And with nothing happening only the caret's blink builds it.
		built = h.app.frames
		h.tt.Advance(10 * time.Second)
		if n := h.app.frames - built; n > 20 {
			t.Errorf("%s: built %d times in ten seconds with nothing happening", p.name, n)
		}
	}
}

func TestTheWordsRememberedAreBounded(t *testing.T) {
	m := newWordMemo(1000, strings.ToUpper)
	for i := range 5000 {
		s := fmt.Sprintf("message %04d", i)
		if m.of(s) != strings.ToUpper(s) || m.of(s) != strings.ToUpper(s) {
			t.Fatal("a wrong answer")
		}
		if n := len(m.now) + len(m.was); n > 2*1000/(2*len(s)) {
			t.Fatalf("%d texts are remembered", n)
		}
	}
	if m.made != 5000 {
		t.Errorf("5,000 texts were made %d times", m.made)
	}
}
