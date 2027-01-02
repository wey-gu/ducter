package protocol

// D1311 (#1054, packages/protocol/src/write-list.ts): one card for a whole batch of writes.

// WriteList is what a card's Go writes: exactly these, in this order.
type WriteList struct {
	N     int             `json:"n"`
	Where string          `json:"where,omitempty"`
	Items []WriteListItem `json:"items"`
	Facts []GoesFact      `json:"facts,omitempty"`
	Note  string          `json:"note,omitempty"`
}

// WriteListItem is one entry: its title whole, and everything else it holds.
type WriteListItem struct {
	Title string   `json:"title"`
	Goes  *GoesOut `json:"goes,omitempty"`
}

// ItemCame is what came of one: done, failed (Why: what the service said), lost or unsure (it may be
// there), left (never begun).
type ItemCame struct {
	S   string `json:"s"`
	Why string `json:"why,omitempty"`
}

// WriteListRun is how a batch goes, in order so far; the latest per decision is the truth.
type WriteListRun struct {
	DecisionID string     `json:"decisionId"`
	TaskID     string     `json:"taskId,omitempty"`
	N          int        `json:"n"`
	Came       []ItemCame `json:"came"`
	Stopped    string     `json:"stopped,omitempty"`
	Ended      bool       `json:"ended,omitempty"`
}

// DidList is a batch in Done for you: what came of each, by its title.
type DidList struct {
	N     int           `json:"n"`
	Where string        `json:"where,omitempty"`
	Items []DidListItem `json:"items"`
}

// DidListItem is one of them.
type DidListItem struct {
	Title string `json:"title"`
	ItemCame
}
