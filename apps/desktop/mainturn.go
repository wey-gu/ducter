package main

import "sync"

// mainTurn runs functions on the main thread in the order they were given,
// without the redraw Window.Update makes (D1317: most of what the home sends
// changes nothing on screen). Do doesn't wait, so the socket's reader goes on
// while the main thread draws.
type mainTurn struct {
	onMain func(func())
	mu     sync.Mutex
	queue  []turnOf
	going  bool
}

type turnOf struct {
	fn   func()
	done chan struct{} // closed when fn ran, or the app has quit and it never will
}

func newMainTurn(onMain func(func())) *mainTurn { return &mainTurn{onMain: onMain} }

// Do runs fn on the main thread after those given before it.
func (m *mainTurn) Do(fn func()) { m.add(turnOf{fn: fn}) }

func (m *mainTurn) add(t turnOf) {
	m.mu.Lock()
	m.queue = append(m.queue, t)
	start := !m.going
	m.going = true
	m.mu.Unlock()
	if start {
		go m.run()
	}
}

// Wait is Do, and returns when fn has run. Never call it on the main thread.
func (m *mainTurn) Wait(fn func()) {
	done := make(chan struct{})
	m.add(turnOf{fn, done})
	<-done
}

func (m *mainTurn) run() {
	for {
		m.mu.Lock()
		fns := m.queue
		m.queue = nil
		if len(fns) == 0 {
			m.going = false
			m.mu.Unlock()
			return
		}
		m.mu.Unlock()
		for _, t := range fns {
			m.onMain(t.fn)
			if t.done != nil {
				close(t.done)
			}
		}
	}
}
