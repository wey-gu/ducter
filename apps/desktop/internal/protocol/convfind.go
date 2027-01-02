package protocol

import "encoding/json"

// D838 (#437): find in the conversation. One hit points at the message that draws it; Marks are
// Unicode code point offsets into Snippet.
type ConvFindHit struct {
	Seq     int64    `json:"seq"`
	TS      string   `json:"ts"`
	Partner string   `json:"partner"`
	Who     string   `json:"who"`
	Snippet string   `json:"snippet"`
	Marks   [][2]int `json:"marks"`
}

// ConvFindReq asks one conversation (the shown partner) or every one of the person's own
// (Partner "all") for the words; BeforeSeq asks the page before that seq.
type ConvFindReq struct {
	T         string `json:"t"` // "conv_find"
	ID        string `json:"id"`
	Q         string `json:"q"`
	Partner   string `json:"partner,omitempty"`
	BeforeSeq int64  `json:"beforeSeq,omitempty"`
}

// ConvFindFrame is the home's answer, newest first, 30 a page.
type ConvFindFrame struct {
	T    string        `json:"t"` // "conv_find_result"
	ID   string        `json:"id"`
	Q    string        `json:"q"`
	Hits []ConvFindHit `json:"hits"`
	More bool          `json:"more"`
	// BackTo: the words were too short for an index, and the home looked no further back than this (D1326).
	BackTo    string `json:"backTo,omitempty"`
	BeforeSeq int64  `json:"beforeSeq,omitempty"`
	Partner   string `json:"partner,omitempty"`
	All       bool   `json:"all,omitempty"`
}

func decodeConvFind(data []byte, f ServerFrame) (ServerFrame, error) {
	var h ConvFindFrame
	if err := json.Unmarshal(data, &h); err != nil {
		return f, err
	}
	f.ConvFind = &h
	return f, nil
}
