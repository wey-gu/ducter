package protocol

import (
	"bytes"
	"encoding/json"
	"errors"
	"slices"
)

// OnHandBase (D1095) holds On hand as the home last sent it on this
// connection, part by part and card by card, so a change (on_hand_change)
// becomes the whole again: everything after it sees on_hand as ever.
// Mirrors packages/protocol/src/on-hand-change.ts.
type OnHandBase struct {
	// Same: the change that came last changes nothing (the home looked again
	// and found the board as it was).
	Same bool

	keys  map[string]json.RawMessage
	cards map[string]json.RawMessage
	order []string
}

// OnHandSame is the frame an on_hand_change that changes nothing becomes
// (D1317): the whole board isn't read and drawn again for it.
const OnHandSame = "on_hand_same"

func (b *OnHandBase) same(set map[string]json.RawMessage, drop []string, cards []json.RawMessage, order []string) bool {
	for k, v := range set {
		if was, ok := b.keys[k]; !ok || !bytes.Equal(was, v) {
			return false
		}
	}
	for _, k := range drop {
		if _, ok := b.keys[k]; ok {
			return false
		}
	}
	for _, c := range cards {
		if was, ok := b.cards[cardID(c)]; !ok || !bytes.Equal(was, c) {
			return false
		}
	}
	return order == nil || slices.Equal(order, b.order)
}

func cardID(raw json.RawMessage) string {
	var c struct {
		TaskID string `json:"taskId"`
	}
	_ = json.Unmarshal(raw, &c)
	return c.TaskID
}

// Whole is data as it came, but for an on_hand_change: that is the on_hand
// it makes, or the change itself when it changes nothing (Same).
func (b *OnHandBase) Whole(data []byte) ([]byte, error) {
	b.Same = false
	head := data[:min(len(data), 64)]
	if !bytes.Contains(head, []byte(`"on_hand`)) {
		return data, nil
	}
	var f struct {
		T      string                     `json:"t"`
		OnHand map[string]json.RawMessage `json:"onHand"`
		Set    map[string]json.RawMessage `json:"set"`
		Drop   []string                   `json:"drop"`
		Cards  []json.RawMessage          `json:"cards"`
		Order  []string                   `json:"order"`
	}
	if err := json.Unmarshal(data, &f); err != nil {
		return nil, err
	}
	switch f.T {
	case "on_hand":
		var tasks []json.RawMessage
		if err := json.Unmarshal(f.OnHand["tasks"], &tasks); err != nil {
			return nil, err
		}
		delete(f.OnHand, "tasks")
		b.keys, b.cards, b.order = f.OnHand, map[string]json.RawMessage{}, nil
		for _, c := range tasks {
			id := cardID(c)
			b.cards[id] = c
			b.order = append(b.order, id)
		}
		return data, nil
	case "on_hand_change":
		if b.keys == nil {
			return nil, errors.New("a change to On hand before On hand")
		}
	default:
		return data, nil
	}
	if b.same(f.Set, f.Drop, f.Cards, f.Order) {
		b.Same = true
		return data, nil
	}
	for _, k := range f.Drop {
		delete(b.keys, k)
	}
	for k, v := range f.Set {
		b.keys[k] = v
	}
	for _, c := range f.Cards {
		b.cards[cardID(c)] = c
	}
	if f.Order != nil {
		b.order = f.Order
		keep := make(map[string]json.RawMessage, len(f.Order))
		for _, id := range f.Order {
			if c, ok := b.cards[id]; ok {
				keep[id] = c
			}
		}
		b.cards = keep
	}
	var out bytes.Buffer
	out.WriteString(`{"t":"on_hand","onHand":{"tasks":[`)
	first := true
	for _, id := range b.order {
		c, ok := b.cards[id]
		if !ok {
			continue
		}
		if !first {
			out.WriteByte(',')
		}
		first = false
		out.Write(c)
	}
	out.WriteByte(']')
	for k, v := range b.keys {
		name, _ := json.Marshal(k)
		out.WriteByte(',')
		out.Write(name)
		out.WriteByte(':')
		out.Write(v)
	}
	out.WriteString("}}")
	return out.Bytes(), nil
}
