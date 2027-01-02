package protocol

import (
	"regexp"
	"slices"
	"strings"
	"time"
)

// D1284: 你不在的时候 / While you were away: one line for each thing with news. The web's twin is
// packages/protocol/src/away.ts; the two are held to the same cases in away_test.go.

// KindAwayLine is what the partner wrote in a turn nobody opened, as its subject's one line.
const KindAwayLine = "away_line"

// AwayLine is the body of an away_line Log event.
type AwayLine struct {
	Subject string  `json:"subject"`
	Title   string  `json:"title"`
	TaskID  string  `json:"taskId,omitempty"`
	Line    string  `json:"line"`
	Text    string  `json:"text,omitempty"` // the whole message, when the line is less than it
	Over    []int64 `json:"over,omitempty"` // the unread lines it takes the place of
	Own     int64   `json:"own,omitempty"`  // the message it stands for, when that one was shown
	Why     string  `json:"why,omitempty"`  // result, change
	Was     string  `json:"was,omitempty"`  // what they were told before
	End     string  `json:"end,omitempty"`  // done, failed
}

// AwayAt is a line and where it stands in the Log.
type AwayAt struct {
	Seq  int64
	TS   string
	Body AwayLine
}

// AwayRow is one subject's row.
type AwayRow struct {
	Subject, Title, TaskID string
	Stand                  []AwayAt // newest first: more than one when a newer line didn't cover an unread older one
	Behind                 []AwayAt // what newer lines took the place of, newest first
	Mark                   string   // changed, failed, done, said (worth a message of its own), or none
}

// AwayShown is how many rows show before 还有 n 件有新消息 / n more with news.
const AwayShown = 5

// AwayGap: read this long after its first line came, they had been away.
const AwayGap = 5 * time.Minute

// AwayRows is a block's lines as its rows: what changed and ended first, then the newest.
func AwayRows(lines []AwayAt) []AwayRow {
	over := map[int64]bool{}
	at := map[string]int{}
	var rows []AwayRow
	for _, l := range lines {
		for _, s := range l.Body.Over {
			over[s] = true
		}
	}
	for _, l := range slices.Backward(lines) {
		i, ok := at[l.Body.Subject]
		if !ok {
			i = len(rows)
			at[l.Body.Subject] = i
			rows = append(rows, AwayRow{Subject: l.Body.Subject, Title: l.Body.Title, TaskID: l.Body.TaskID, Mark: l.Body.End})
		}
		r := &rows[i]
		if over[l.Seq] {
			r.Behind = append(r.Behind, l)
			continue
		}
		r.Stand = append(r.Stand, l)
		if l.Body.Own != 0 && l.Body.Why == "change" {
			r.Mark = "changed"
		} else if l.Body.Own != 0 && r.Mark == "" {
			r.Mark = "said"
		}
	}
	rank := map[string]int{"changed": 0, "failed": 1, "done": 2, "said": 3, "": 4}
	slices.SortStableFunc(rows, func(a, b AwayRow) int {
		if d := rank[a.Mark] - rank[b.Mark]; d != 0 {
			return d
		}
		return int(b.Stand[0].Seq - a.Stand[0].Seq)
	})
	return rows
}

var awayPara = regexp.MustCompile(`\n\s*\n`)

// Words is what the row says: worth a message of its own, the first paragraph whole; any other, its line.
func (l AwayAt) Words() string {
	if l.Body.Own != 0 && l.Body.Text != "" {
		return awayPara.Split(strings.TrimSpace(l.Body.Text), 2)[0]
	}
	return l.Body.Line
}

// Rest is what opening the row adds: the words it doesn't say yet.
func (l AwayAt) Rest() string {
	text := strings.TrimSpace(l.Body.Text)
	if rest, ok := strings.CutPrefix(text, l.Words()); ok {
		return strings.TrimSpace(rest)
	}
	return text
}

// WasAway says whether a block read at readAt came while they were away.
func WasAway(lines []AwayAt, readAt string) bool {
	if len(lines) == 0 {
		return false
	}
	first, err1 := time.Parse(time.RFC3339, lines[0].TS)
	read, err2 := time.Parse(time.RFC3339, readAt)
	return err1 == nil && err2 == nil && read.Sub(first) >= AwayGap
}
