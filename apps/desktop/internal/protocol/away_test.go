package protocol

import (
	"fmt"
	"reflect"
	"testing"
)

// The same cases as packages/protocol/test/away.test.ts.
func awayAt(seq int64, subject string, b AwayLine) AwayAt {
	b.Subject, b.Title = subject, subject
	if b.Line == "" {
		b.Line = fmt.Sprint("line ", seq)
	}
	return AwayAt{Seq: seq, TS: fmt.Sprintf("2026-12-31T08:%02d:00.000Z", seq), Body: b}
}

func TestAwayRows(t *testing.T) {
	rows := AwayRows([]AwayAt{awayAt(1, "a", AwayLine{}), awayAt(2, "b", AwayLine{}), awayAt(3, "a", AwayLine{Over: []int64{1}}), awayAt(4, "a", AwayLine{})})
	if len(rows) != 2 || rows[0].Subject != "a" || len(rows[0].Stand) != 2 || rows[0].Stand[0].Seq != 4 || rows[0].Stand[1].Seq != 3 || len(rows[0].Behind) != 1 || rows[0].Behind[0].Seq != 1 {
		t.Fatalf("%+v", rows)
	}
	rows = AwayRows([]AwayAt{
		awayAt(1, "said", AwayLine{Own: 101}), awayAt(2, "done", AwayLine{End: "done"}), awayAt(3, "changed", AwayLine{Own: 103, Why: "change", Was: "today"}),
		awayAt(4, "old", AwayLine{}), awayAt(5, "failed", AwayLine{End: "failed"}), awayAt(6, "new", AwayLine{}),
	})
	var got, marks []string
	for _, r := range rows {
		got, marks = append(got, r.Subject), append(marks, r.Mark)
	}
	if !reflect.DeepEqual(got, []string{"changed", "failed", "done", "said", "new", "old"}) || !reflect.DeepEqual(marks, []string{"changed", "failed", "done", "said", "", ""}) {
		t.Fatal(got, marks)
	}
}

func TestAwayWords(t *testing.T) {
	for _, x := range []struct {
		b           AwayLine
		words, rest string
	}{
		{AwayLine{Own: 9, Line: "It is out.", Text: "It is out. Everyone gets it by noon.\n\n- one\n- two"}, "It is out. Everyone gets it by noon.", "- one\n- two"},
		{AwayLine{Line: "Two left.", Text: "Two left. Then it goes out."}, "Two left.", "Then it goes out."},
		{AwayLine{Line: "Two le…", Text: "Two left of the four."}, "Two le…", "Two left of the four."},
		{AwayLine{Line: "Two left."}, "Two left.", ""},
	} {
		if l := awayAt(1, "a", x.b); l.Words() != x.words || l.Rest() != x.rest {
			t.Errorf("%q %q", l.Words(), l.Rest())
		}
	}
	l := []AwayAt{awayAt(1, "a", AwayLine{})}
	if WasAway(l, "") || WasAway(l, "2026-12-31T08:05:00Z") || !WasAway(l, "2026-12-31T08:06:00Z") {
		t.Error("away is five minutes or more")
	}
}
