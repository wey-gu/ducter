package move

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestEvery(t *testing.T) {
	at := func(s string) State { return State{Known: true, View: View{Leaving: &Leaving{At: s}}} }
	if d := Every(at("idle"), false, 0); d != 0 {
		t.Errorf("at rest, nobody looking: asked every %v", d)
	}
	if d := Every(at("idle"), true, 0); d != 4*time.Second {
		t.Errorf("at rest, somebody looking: %v", d)
	}
	if d := Every(at("sending"), false, 0); d > time.Second {
		t.Errorf("sending: %v", d)
	}
	// Backing off, and never further than 4 s: the new one may be up any second.
	last := time.Duration(0)
	for n := 1; n < 9; n++ {
		d := Every(at("sending"), false, n)
		if d < last || d > 4*time.Second {
			t.Errorf("fail %d: %v after %v", n, d, last)
		}
		last = d
	}
	if d := Every(at("idle"), false, 2); d != 0 {
		t.Errorf("a home at rest that went away is not this client's to look for: %v", d)
	}
}

// The state survives the port changing hands: silence, then something with no door, never blanks it.
func TestKeepsStateThroughASilence(t *testing.T) {
	mode := "ok"
	var got []string
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer t" {
			t.Errorf("token %q", r.Header.Get("Authorization"))
		}
		var v Verb
		if r.Method == "POST" {
			_ = json.NewDecoder(r.Body).Decode(&v)
			got = append(got, v.Do)
		}
		if mode == "quiet" {
			w.WriteHeader(503)
			return
		}
		_, _ = w.Write([]byte(`{"leaving":{"at":"sending","sent":3,"size":9}}`))
	}))
	defer s.Close()
	changed := 0
	c := New(func() (string, string) { return s.URL, "t" }, func() { changed++ })
	if st := c.Ask(context.Background()); !st.Known || st.View.Leaving.Sent != 3 {
		t.Fatalf("%+v", st)
	}
	c.Ask(context.Background())
	if changed != 1 {
		t.Errorf("the same answer twice drew %d times", changed)
	}
	mode = "quiet"
	st := c.Ask(context.Background())
	if st.View.Leave() != "sending" || st.QuietSince.IsZero() {
		t.Errorf("lost its state in a silence: %+v", st)
	}
	c.Do(Verb{Do: "stay"})
	c.Do(Verb{Do: "go_now"}) // a second press while the first is on its way
	if st := c.Ask(context.Background()); st.Sending || !st.Unsent {
		t.Errorf("a verb nobody heard: %+v", st)
	}
	mode = "ok"
	if st := c.Ask(context.Background()); !st.QuietSince.IsZero() {
		t.Errorf("still quiet: %+v", st)
	}
	if len(got) != 1 || got[0] != "stay" {
		t.Errorf("sent %v", got)
	}
}

func TestAnotherHomesDoorStartsOver(t *testing.T) {
	old := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"leaving":{"at":"gone","taken":true}}`))
	}))
	defer old.Close()
	to := old.URL
	c := New(func() (string, string) { return to, "" }, nil)
	c.Ask(context.Background())
	to = "http://127.0.0.1:1"
	if st := c.Ask(context.Background()); st.Known {
		t.Errorf("the new home wears the old one's state: %+v", st)
	}
}

func TestFolder(t *testing.T) {
	d := t.TempDir()
	if !NewHere(d) || Away(d) {
		t.Error("an empty folder is new and not away")
	}
	w := t.TempDir()
	_ = os.WriteFile(filepath.Join(w, "worker.json"), nil, 0o600)
	if NewHere(w) {
		t.Error("a Mac that does tasks for another Ducter is not new")
	}
	_ = os.WriteFile(filepath.Join(d, "ducter.db"), nil, 0o600)
	if NewHere(d) {
		t.Error("a folder with a Log is not new")
	}
	_ = os.WriteFile(filepath.Join(d, "move-gone.json"), []byte("{}"), 0o600)
	if !Away(d) {
		t.Error("gone is away")
	}
}
