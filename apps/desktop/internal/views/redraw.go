package views

import (
	"fmt"
	"maps"
	"slices"
	"strings"
	"time"

	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// When a frame from the home is drawn (D1317). Every step of every task goes
// to every window, and building a frame is the app's largest cost, so:
//
//   - a frame the person is waiting on (the conversation, the board, the task
//     that is open) is drawn at once, as ever;
//   - the steps of tasks that are not open change a few words at most: they are
//     drawn at once when nothing was drawn for stepsEvery, else together when
//     that is over;
//   - a board that came back the same is not drawn.

// stepsEvery is how often, at most, steps of tasks that are not open draw the window.
const stepsEvery = time.Second

// Take gives the app a frame and says when the windows are drawn for it: now
// (0), in that long unless something draws them before (more than 0: call
// Owed then), or not at all (less than 0).
func (a *App) Take(f protocol.ServerFrame) time.Duration {
	wait := a.take(f)
	kind := f.T
	if kind == "events" && a.tookElsewhere {
		kind = "events, only steps of tasks not open"
	}
	a.saw(kind, wait == 0)
	return wait
}

func (a *App) take(f protocol.ServerFrame) time.Duration {
	if f.T == protocol.OnHandSame {
		if len(a.ahead) == 0 && a.inDoubt == nil {
			return -1
		}
		// What was moved here ahead of the home's word is settled by it.
		a.aheadSettled()
		a.aheadShow()
		if a.inDoubt != nil {
			a.settleInDoubt()
		}
		return 0
	}
	a.tookElsewhere = a.stepsElsewhere(f)
	a.Receive(f)
	if !a.tookElsewhere {
		return 0
	}
	if wait := stepsEvery - a.Now().Sub(a.drawnAt); wait > 0 {
		if a.drawOwed {
			return -1 // one wait serves them all
		}
		a.drawOwed = true
		return wait
	}
	return 0
}

// Owed says whether the wait Take asked for still has something to draw.
func (a *App) Owed() bool { return a.drawOwed }

// Drew notes that the windows are being drawn with all that came.
func (a *App) Drew() { a.drawOwed, a.drawnAt = false, a.Now() }

// stepsElsewhere: a frame of nothing but steps of tasks that are not open.
func (a *App) stepsElsewhere(f protocol.ServerFrame) bool {
	if f.T != "events" || len(f.Events) == 0 {
		return false
	}
	for i := range f.Events {
		ev := &f.Events[i]
		id, ok := strings.CutPrefix(ev.Stream, "task:")
		if !ok || ev.Kind != protocol.KindTaskEvent || a.Route == RouteTask && a.TaskID == id {
			return false
		}
	}
	return true
}

// kindSeen counts one kind of frame from the home: how many came and how many
// of them drew the windows at once.
type kindSeen struct{ came, drew int }

func (a *App) saw(kind string, drew bool) {
	if a.seen == nil {
		a.seen = map[string]kindSeen{}
	}
	n := a.seen[kind]
	n.came++
	if drew {
		n.drew++
	}
	a.seen[kind] = n
}

// Weight is what the window holds and how often it was drawn, in counts only
// (the app's profile, profile_unix.go).
func (a *App) Weight() string {
	var b strings.Builder
	fmt.Fprintf(&b, "frames built: %d\n", a.frames)
	m := a.med()
	tiles, bytes := 0, 0
	for _, p := range m.tiles {
		if p.bmp != nil {
			tiles, bytes = tiles+1, bytes+p.cost
		}
	}
	fmt.Fprintf(&b, "pictures held for their tiles: %d, %d MB; whole: %d; file glimpses: %d\n", tiles, bytes>>20, len(m.pics), len(m.glimpses))
	steps := 0
	for _, t := range a.S.Tasks {
		steps += len(t.Events)
	}
	fmt.Fprintf(&b, "tasks known: %d; their events held: %d; the conversation's: %d\n\nframes from the home (came, drawn at once):\n", len(a.S.Tasks), steps, len(a.S.Channel))
	for _, k := range slices.Sorted(maps.Keys(a.seen)) {
		fmt.Fprintf(&b, "  %s: %d, %d\n", k, a.seen[k].came, a.seen[k].drew)
	}
	return b.String()
}
