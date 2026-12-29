package store

import (
	"testing"

	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// #980: a home before 0.1.334 wrote one settled offer for every message. With the offer itself on
// an older page, each one was drawn as if it answered the message above it.
func TestASettledOfferOnAnOlderPageDrawsNothing(t *testing.T) {
	offer := func(id, revises, answered string) protocol.Finds {
		return protocol.Finds{NoteID: id, Rung: "day_after", Opening: "Want me to say one line each morning?", Finds: []protocol.FindView{}, Ask: "day_after", Revises: revises, Answered: answered}
	}
	ev := func(seq int64, o protocol.Origin, k string, body any) protocol.LogEvent {
		return protocol.NewEvent(seq, "2026-12-28T15:25:00Z", "default", "channel", o, k, body)
	}
	evs := []protocol.LogEvent{
		ev(1, protocol.OriginPartner, protocol.KindFinds, offer("n0", "", "")),
		ev(2, protocol.OriginUser, protocol.KindUserMsg, protocol.UserMsg{Text: "666"}),
		ev(3, protocol.OriginPartner, protocol.KindFinds, offer("n1", "n0", "ignored")),
		ev(4, protocol.OriginUser, protocol.KindUserMsg, protocol.UserMsg{Text: "888"}),
		ev(5, protocol.OriginPartner, protocol.KindFinds, offer("n2", "n0", "ignored")),
	}
	s := New()
	s.Apply(protocol.ServerFrame{T: "events", Events: evs[1:]})
	only := func(when string) {
		t.Helper()
		if len(s.Channel) != 2 || s.Channel[0].Finds != nil || s.Channel[1].Finds != nil {
			t.Fatalf("%s: want the person's two messages alone, got %d rows", when, len(s.Channel))
		}
	}
	only("the newest page")
	s.Older.Asked = 2
	s.Apply(protocol.ServerFrame{T: "channel_history", BeforeSeq: 2, Events: evs[:1]})
	only("with the older page in")

	n := New()
	fold := func(id, says string) protocol.Finds {
		return protocol.Finds{NoteID: id, Revises: "a", Rung: "fold", Opening: says, Finds: []protocol.FindView{}}
	}
	n.Apply(protocol.ServerFrame{T: "events", Events: []protocol.LogEvent{
		ev(2, protocol.OriginPartner, protocol.KindFinds, fold("b", "one")),
		ev(3, protocol.OriginPartner, protocol.KindFinds, fold("c", "two")),
	}})
	if len(n.Channel) != 1 || n.Channel[0].Finds.Opening != "two" {
		t.Fatalf("two revisions of a note on an older page are one row, got %d", len(n.Channel))
	}
}
