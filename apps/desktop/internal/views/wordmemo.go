package views

import "sync"

// wordMemo remembers what a pure function of one text gave (D1317): every
// frame asks again for the same titles and messages made ready to draw, and
// making them (regular expressions, where Chinese may break) was the largest
// part of building a frame. It holds at most max bytes of texts and answers in
// each of two halves: past that the older half goes.
type wordMemo struct {
	make func(string) string
	max  int

	mu       sync.Mutex
	now, was map[string]string
	size     int
	made     int // how often it was made, for the tests
}

func newWordMemo(max int, make func(string) string) *wordMemo {
	return &wordMemo{make: make, max: max}
}

func (m *wordMemo) of(s string) string {
	if s == "" {
		return m.make(s)
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if v, ok := m.now[s]; ok {
		return v
	}
	v, ok := m.was[s]
	if !ok {
		v = m.make(s)
		m.made++
	}
	n := len(s) + len(v)
	if m.now == nil || m.size+n > m.max {
		m.was, m.now, m.size = m.now, map[string]string{}, 0
	}
	m.now[s] = v
	m.size += n
	return v
}

// wordsHeld is the bound of each memo's half: some thousand messages' texts.
const wordsHeld = 2 << 20
