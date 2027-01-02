package main

import "testing"

func TestMainTurnKeepsTheOrder(t *testing.T) {
	m := newMainTurn(func(fn func()) { fn() })
	var got []int
	for i := range 500 {
		m.Do(func() { got = append(got, i) })
	}
	n := 0
	m.Wait(func() { n = len(got) }) // after every one before it
	if n != 500 {
		t.Fatalf("%d of 500 ran before what waited for them", n)
	}
	for i, v := range got {
		if v != i {
			t.Fatalf("%d came where %d should", v, i)
		}
	}
}

func TestMainTurnNeverWaitsOnAnAppThatQuit(t *testing.T) {
	newMainTurn(func(func()) {}).Wait(func() { t.Error("ran") }) // the main loop drops what comes after the quit
}
