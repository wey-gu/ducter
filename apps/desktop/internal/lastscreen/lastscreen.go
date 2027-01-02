// Package lastscreen keeps what the window last showed, so the next launch draws it in its first
// frame and the home's answer only brings what is newer (D1172; the web's glance, D209). It keeps
// the home's own frames as they came: the welcome, the partners, On hand and the newest
// stretch of the shown partner's conversation. The file is the app's own, 0600, for one
// home; it is never the truth, only the picture until the home speaks.
package lastscreen

import (
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"time"

	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

const (
	version = 1
	// Events is how much of the conversation is kept (the web's GLANCE_EVENTS).
	Events = 400
	// Every is how often the file is written at most.
	Every = 5 * time.Second
)

// whole are the frames kept as they came, the newest of each, in the order they are shown.
var whole = []string{"welcome", "partners", "first_screen", "on_hand"}

type file struct {
	V      int                        `json:"v"`
	Home   string                     `json:"home"`
	Whole  map[string]json.RawMessage `json:"whole"`
	Events []protocol.LogEvent        `json:"events"`
}

// Keeper keeps one window's last screen.
type Keeper struct {
	path string
	home func() string

	mu      sync.Mutex
	persona string
	whole   map[string]json.RawMessage
	events  map[string]map[int64]protocol.LogEvent // by partner, then seq
	head    int64
	timer   *time.Timer
	writing sync.Mutex
}

// Open keeps the last screen in dir; home names the Ducter the window is on, so another's never shows.
func Open(dir string, home func() string) *Keeper {
	return &Keeper{path: filepath.Join(dir, "last-screen.json"), home: home, whole: map[string]json.RawMessage{}, events: map[string]map[int64]protocol.LogEvent{}}
}

// Load is the frames that draw the last screen of this home and this partner ("" for the default
// one, whose id only the home knows); nil when there is none.
func (k *Keeper) Load(persona string) []protocol.ServerFrame {
	raw, err := os.ReadFile(k.path)
	if err != nil {
		return nil
	}
	var f file
	if json.Unmarshal(raw, &f) != nil || f.V != version || f.Home != k.home() || f.Whole["welcome"] == nil {
		return nil
	}
	var out []protocol.ServerFrame
	for _, t := range whole {
		if f.Whole[t] == nil {
			continue
		}
		fr, err := protocol.DecodeServerFrame(f.Whole[t])
		if err != nil || fr.T != t {
			return nil
		}
		if t == "welcome" && persona != "" && fr.Persona != persona {
			return nil
		}
		if t == "on_hand" && len(f.Events) > 0 { // as a hello is answered: the conversation, then On hand
			out = append(out, protocol.ServerFrame{T: "events", Events: f.Events})
		}
		out = append(out, fr)
	}
	k.mu.Lock()
	defer k.mu.Unlock()
	k.persona, k.head, k.whole = out[0].Persona, out[0].HeadSeq, f.Whole
	k.note(f.Events)
	return out
}

// Take notes one frame from the home: its JSON, and what it decoded to.
func (k *Keeper) Take(raw []byte, f protocol.ServerFrame) {
	k.mu.Lock()
	defer k.mu.Unlock()
	switch f.T {
	case "welcome":
		if f.HeadSeq < k.head { // the Log started over
			k.events = map[string]map[int64]protocol.LogEvent{}
			k.whole = map[string]json.RawMessage{}
		}
		k.persona, k.head = f.Persona, f.HeadSeq
	case "partner_peek": // a switch to it asks only for what is newer
		k.noteFor(f.Persona, f.Events)
		return
	case "events":
		if k.note(f.Events) { // a task's steps are not on the last screen: nothing to write for them (D1317)
			k.soon()
		}
		return
	}
	for _, t := range whole {
		if t == f.T {
			k.whole[t] = append(json.RawMessage(nil), raw...)
			k.soon()
			return
		}
	}
}

// note keeps what of evs the last screen draws, and says whether any is.
func (k *Keeper) note(evs []protocol.LogEvent) bool { return k.noteFor(k.persona, evs) }

func (k *Keeper) noteFor(persona string, evs []protocol.LogEvent) bool {
	kept := false
	m := k.events[persona]
	if m == nil {
		m = map[int64]protocol.LogEvent{}
		k.events[persona] = m
	}
	for _, e := range evs {
		k.head = max(k.head, e.Seq)
		if e.Stream == "channel" {
			m[e.Seq], kept = e, true
		}
	}
	if len(m) > 2*Events {
		last := newest(m)
		clear(m)
		for _, e := range last {
			m[e.Seq] = e
		}
	}
	return kept
}

// newest is the newest stretch in order, without the revisions a later one replaced.
func newest(m map[int64]protocol.LogEvent) []protocol.LogEvent {
	gone := map[int64]bool{}
	for _, e := range m {
		if e.Supersedes != 0 {
			gone[e.Supersedes] = true
		}
	}
	out := make([]protocol.LogEvent, 0, len(m))
	for _, e := range m {
		if !gone[e.Seq] {
			out = append(out, e)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Seq < out[j].Seq })
	return out[max(0, len(out)-Events):]
}

func (k *Keeper) soon() {
	if k.timer == nil {
		k.timer = time.AfterFunc(Every, k.Flush)
	}
}

// Flush writes what changed since the last write; call it as the app goes.
func (k *Keeper) Flush() {
	k.writing.Lock()
	defer k.writing.Unlock()
	k.mu.Lock()
	if k.timer == nil || k.whole["welcome"] == nil {
		k.mu.Unlock()
		return
	}
	k.timer.Stop()
	k.timer = nil
	f := file{V: version, Whole: map[string]json.RawMessage{}, Events: newest(k.events[k.persona])}
	for t, raw := range k.whole {
		f.Whole[t] = raw
	}
	k.mu.Unlock()
	f.Home = k.home()
	data, err := json.Marshal(f)
	if err != nil {
		return
	}
	if os.MkdirAll(filepath.Dir(k.path), 0o700) != nil {
		return
	}
	tmp := k.path + ".part"
	if os.WriteFile(tmp, data, 0o600) == nil {
		_ = os.Rename(tmp, k.path)
	}
}

// Forget drops it all, for a window that now talks to another Ducter.
func (k *Keeper) Forget() {
	k.writing.Lock()
	defer k.writing.Unlock()
	k.mu.Lock()
	defer k.mu.Unlock()
	if k.timer != nil {
		k.timer.Stop()
		k.timer = nil
	}
	k.persona, k.head = "", 0
	k.whole, k.events = map[string]json.RawMessage{}, map[string]map[int64]protocol.LogEvent{}
	_ = os.Remove(k.path)
}
