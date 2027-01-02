package protocol

import (
	"encoding/json"
	"reflect"
	"testing"
)

// D1095: a change made whole is the On hand the home holds.
func TestOnHandBase(t *testing.T) {
	var b OnHandBase
	if _, err := b.Whole([]byte(`{"t":"on_hand_change","cards":[]}`)); err == nil {
		t.Error("a change before the whole was taken")
	}
	for i, s := range []struct{ in, want string }{
		{`{"t":"on_hand","onHand":{"tasks":[{"taskId":"a","title":"A"},{"taskId":"b","title":"B"}],"counts":{"working":2},"away":["z"]}}`, ""},
		{`{"t":"on_hand_change","cards":[{"taskId":"b","title":"B2"}]}`,
			`{"tasks":[{"taskId":"a","title":"A"},{"taskId":"b","title":"B2"}],"counts":{"working":2},"away":["z"]}`},
		{`{"t":"on_hand_change","set":{"counts":{"working":3}},"drop":["away"],"cards":[{"taskId":"c","title":"C"}],"order":["c","b"]}`,
			`{"tasks":[{"taskId":"c","title":"C"},{"taskId":"b","title":"B2"}],"counts":{"working":3}}`},
		{`{"t":"on_hand_change"}`, "same"}, // D1317: nothing changed, nothing is made again
		{`{"t":"on_hand_change","set":{"counts":{"working":3}},"drop":["away"],"cards":[{"taskId":"b","title":"B2"}],"order":["c","b"]}`, "same"},
		{`{"t":"on_hand_change","set":{"counts":{"working":4}}}`,
			`{"tasks":[{"taskId":"c","title":"C"},{"taskId":"b","title":"B2"}],"counts":{"working":4}}`},
		{`{"t":"on_hand_change","order":[]}`, `{"tasks":[],"counts":{"working":4}}`},
		{`{"t":"pong"}`, ""},
	} {
		got, err := b.Whole([]byte(s.in))
		if err != nil {
			t.Fatalf("%d: %v", i, err)
		}
		if b.Same != (s.want == "same") {
			t.Errorf("%d: same is %v", i, b.Same)
		}
		if s.want == "" || b.Same {
			if string(got) != s.in {
				t.Errorf("%d: changed a frame that is whole", i)
			}
			continue
		}
		var x, y any
		if err := json.Unmarshal(got, &x); err != nil {
			t.Fatalf("%d: %v in %s", i, err, got)
		}
		_ = json.Unmarshal([]byte(`{"t":"on_hand","onHand":`+s.want+`}`), &y)
		if !reflect.DeepEqual(x, y) {
			t.Errorf("%d: %s, want %s", i, got, s.want)
		}
	}
}
