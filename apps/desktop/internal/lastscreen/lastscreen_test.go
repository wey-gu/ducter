package lastscreen

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

func take(t *testing.T, k *Keeper, js string) {
	t.Helper()
	f, err := protocol.DecodeServerFrame([]byte(js))
	if err != nil {
		t.Fatal(err)
	}
	k.Take([]byte(js), f)
}

func say(seq int, stream string, supersedes int) string {
	b, _ := json.Marshal(map[string]any{"t": "events", "events": []any{map[string]any{"seq": seq, "ts": "2026-12-26T02:00:00Z", "persona": "p", "stream": stream, "origin": "partner", "kind": "x", "body": map[string]any{"n": seq}, "supersedes": supersedes}}})
	return string(b)
}

func TestKeepsTheLastScreen(t *testing.T) {
	dir, home := t.TempDir(), "fp-a"
	at := func() string { return home }
	k := Open(dir, at)
	if k.Load("") != nil {
		t.Fatal("a screen from nowhere")
	}
	take(t, k, `{"t":"welcome","persona":"p","personaName":"Ducter","headSeq":3}`)
	take(t, k, say(1, "channel", 0))
	take(t, k, say(2, "channel", 1)) // a living message said again
	take(t, k, say(3, "task:t1", 0))
	take(t, k, `{"t":"on_hand","onHand":{"tasks":[]}}`)
	k.Flush()
	if st, err := os.Stat(filepath.Join(dir, "last-screen.json")); err != nil || st.Mode().Perm() != 0o600 {
		t.Fatalf("the file: %v %v", st, err)
	}
	got := Open(dir, at).Load("p")
	if len(got) != 3 || got[0].T != "welcome" || got[1].T != "events" || got[2].T != "on_hand" {
		t.Fatalf("frames: %+v", got)
	}
	if evs := got[1].Events; len(evs) != 1 || evs[0].Seq != 2 || string(evs[0].Body) != `{"n":2}` {
		t.Fatalf("events: %+v", evs)
	}
	if Open(dir, at).Load("q") != nil {
		t.Error("another partner's conversation")
	}

	// The next launch hears only what is newer, and keeps both.
	k = Open(dir, at)
	k.Load("p")
	take(t, k, `{"t":"welcome","persona":"p","personaName":"Ducter","headSeq":4}`)
	take(t, k, say(4, "channel", 0))
	k.Flush()
	if got = Open(dir, at).Load(""); len(got[1].Events) != 2 {
		t.Errorf("after a second launch: %+v", got[1].Events)
	}

	// A Log that started over, and another home, show nothing of this one.
	take(t, k, `{"t":"welcome","persona":"p","personaName":"Ducter","headSeq":1}`)
	k.Flush()
	if got = Open(dir, at).Load(""); len(got) != 1 {
		t.Errorf("a Log that started over: %+v", got)
	}
	home = "fp-b"
	if Open(dir, at).Load("") != nil {
		t.Error("another home's screen")
	}
	k.Forget()
	if _, err := os.Stat(filepath.Join(dir, "last-screen.json")); err == nil {
		t.Error("still there after Forget")
	}
}
