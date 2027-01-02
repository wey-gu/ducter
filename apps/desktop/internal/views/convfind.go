package views

// D838 (#437): 在对话里找 / Find in the conversation. ⌘F in the conversation opens this, never
// Find anything; the field searches the conversation's own streams (the words either side said,
// the task cards and reports shown in it), newest first 30 a page. A tap switches to the hit's
// partner first when it is another's, pages back until the message is held, and briefly marks it.
// Esc or Back comes back to the latest.

import (
	"fmt"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/client"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
	"github.com/wey-gu/ducter/apps/desktop/internal/store"
)

// convFindDebounce is how long the words rest before the home is asked.
const convFindDebounce = 140 * time.Millisecond

// convFindState is the sheet's field, its scope and its pages.
type convFindState struct {
	open    bool
	q       string
	typed   string
	typedAt time.Time
	sent    string
	reqN    int
	wantID  string
	all     bool
	hits    []protocol.ConvFindHit
	more    bool
	backTo  string // D1326: the home looked back to this time only
	at      int
	loading bool
	focus   bool
	opened  bool // a hit was opened: closing the find goes back to the latest
	landing bool // a hit is being landed on: the sheet closed on purpose
}

// OpenConvFind is ⌘F in the conversation (and the phone bar's magnifier on the web).
func (a *App) OpenConvFind() {
	if a.Route != RouteConversation {
		a.Route = RouteConversation
	}
	a.cf = convFindState{open: true, focus: true}
}

// convFindAsk sends the words once they rest, or the next page when more is asked for.
func (a *App) convFindAsk(c *ui.Context) {
	cf := &a.cf
	q := strings.TrimSpace(cf.q)
	now := c.Now()
	if q != cf.typed {
		cf.typed, cf.typedAt, cf.at = q, now, 0
	}
	if q == "" || q == cf.sent {
		return
	}
	if left := convFindDebounce - now.Sub(cf.typedAt); left > 0 {
		c.After(left)
		return
	}
	cf.reqN++
	cf.sent, cf.wantID, cf.loading = q, fmt.Sprintf("cf%d", cf.reqN), true
	req := protocol.ConvFindReq{T: "conv_find", ID: cf.wantID, Q: q}
	if cf.all {
		req.Partner = "all"
	}
	a.send(req)
}

// convFindMore asks the page before the oldest hit held.
func (a *App) convFindMore() {
	cf := &a.cf
	if !cf.more || cf.loading || len(cf.hits) == 0 {
		return
	}
	cf.reqN++
	cf.wantID, cf.loading = fmt.Sprintf("cf%d", cf.reqN), true
	req := protocol.ConvFindReq{T: "conv_find", ID: cf.wantID, Q: cf.sent, BeforeSeq: cf.hits[len(cf.hits)-1].Seq}
	if cf.all {
		req.Partner = "all"
	}
	a.send(req)
}

// tookConvFind holds the answer. The palette's own answer (an id beginning with its PaletteID)
// stays with the palette; the sheet appends a page before, or replaces the first page.
func (a *App) tookConvFind(f protocol.ServerFrame) {
	h := f.ConvFind
	if h == nil {
		return
	}
	if strings.HasPrefix(h.ID, store.PaletteID) {
		a.S.Past.PaletteConv = h
		a.S.Past.Version++
		return
	}
	cf := &a.cf
	if h.ID != cf.wantID {
		return
	}
	cf.loading = false
	if h.BeforeSeq > 0 {
		cf.hits = append(cf.hits, h.Hits...)
	} else {
		cf.hits = h.Hits
	}
	cf.more, cf.backTo = h.More, h.BackTo
}

// convFindWho is a hit's voice, in the person's words.
func (a *App) convFindWho(h protocol.ConvFindHit) string {
	if h.Who == "you" {
		return a.L.T("reply.you")
	}
	return a.ownerName(h.Partner)
}

// openConvHit lands a hit: its partner first, then the message.
func (a *App) openConvHit(h protocol.ConvFindHit) {
	a.cf.opened, a.cf.landing, a.cf.open = true, true, false
	a.OpenAtSeq(h.Seq, h.Partner)
}

// OpenAtSeq opens the conversation at a message, switching to its partner first when needed.
func (a *App) OpenAtSeq(seq int64, partner string) {
	if partner != "" && partner != a.shownPartnerID() {
		a.SwitchPartner(partner)
	}
	a.Route = RouteConversation
	a.openAt = &openAt{seq: seq, partner: partner, until: a.Now().Add(12 * time.Second)}
}

// openAt is a message being paged back to, until it is held.
type openAt struct {
	seq     int64
	partner string
	findID  string
	tries   int
	until   time.Time
}

// landOpen pages back until the message is held and puts it in view with its found tint. It runs
// once a frame from the conversation, after the rows are known.
func (a *App) landOpen(c *ui.Context, rows []row) {
	o := a.openAt
	if o == nil {
		return
	}
	// A partner switch's hello is still on its way: land in the conversation it asked for, never
	// in the one it left.
	if o.partner != "" && o.partner != a.shownPartnerID() || a.sw.to != "" {
		return
	}
	for i, r := range rows {
		e := r.entry
		if e != nil && (e.FirstSeq == o.seq || e.Event.Seq == o.seq || a.livingAsks(e, o.seq)) {
			a.openAt = nil
			a.list.ScrollTo(i, ui.Center)
			a.rp.found.seq, a.rp.found.findID, a.rp.found.at = o.seq, o.findID, a.Now()
			c.Invalidate()
			return
		}
	}
	if a.Status == client.Connected && a.S.MoreOlder() && !a.S.LoadingOlder() {
		before := a.S.Older.From
		a.S.OlderAsked(before)
		a.send(protocol.ChannelHistoryReq{T: "channel_history", BeforeSeq: before, Limit: store.OlderPage})
		return
	}
	if a.S.LoadingOlder() {
		return
	}
	o.tries++
	if a.Now().Before(o.until) && o.tries < 12 {
		return // the home had nothing older: let the page draw once, then say so
	}
	a.openAt = nil
	c.Toast(a.L.T("reply.gone"))
}

// convFindSheet draws the find while it is open.
func (a *App) convFindSheet(c *ui.Context) {
	if !a.cf.open {
		return
	}
	t := a.T
	w, h := c.Size()
	if w <= 0 {
		w = 1040
	}
	if h <= 0 {
		h = 760
	}
	cf := &a.cf
	a.convFindAsk(c)
	q := strings.TrimSpace(cf.q)
	keys := func() bool {
		switch {
		case c.Shortcut(ui.Cmd, ui.KeyF), c.Shortcut(0, ui.KeyEscape):
			if q != "" && !c.Shortcut(ui.Cmd, ui.KeyF) {
				cf.q, cf.sent, cf.hits, cf.more = "", "", nil, false
				cf.focus = true
				return true
			}
			cf.open = false
			return true
		case c.Shortcut(0, ui.KeyDown):
			if len(cf.hits) > 0 {
				cf.at = min(cf.at+1, len(cf.hits)-1)
			}
		case c.Shortcut(0, ui.KeyUp):
			cf.at = max(cf.at-1, 0)
		case c.Shortcut(0, ui.KeyEnter):
			if len(cf.hits) > 0 {
				a.openConvHit(cf.hits[min(cf.at, len(cf.hits)-1)])
				return true
			}
		}
		return false
	}
	a.dialogBase(c, &cf.open, func(back, panel ui.Element) {
		back.Background(t.Scrim)
		if keys() {
			return
		}
		panel.Width(min(w-2*t.S6, 720)).MaxHeight(sheetBack(c, back, h)).Radius(t.RadiusXL).Background(t.Surface).
			Shadow(0, t.Floating.Y, t.Floating.Blur, 0, t.Floating.Color).Label(a.L.T("convfind.label"))
		ui.Column(c).Padding(t.S5, t.S6, t.S5, t.S6).Gap(t.S4).Children(func() {
			uiText(c.Key("cf-title"), a.L.T("convfind.label")).FontSize(t.XL).FontWeight(700).TextColor(t.Ink).SingleLine()
			in := a.findBox(c, "convfind", a.L.T("convfind.field"), &cf.q, nil)
			if cf.focus {
				in.Focus()
				cf.focus = false
			}
			if a.manyPartners() {
				// The switch says what it is: its name and line beside it, as on the web (a bare
				// switch with only the line under it read as an unlabelled toggle).
				all := cf.all
				flipped := false
				ui.Row(c.Key("cf-all")).Gap(t.S3).AlignItems(ui.Center).Children(func() {
					ui.Column(c.Key("cf-all-words")).Grow(1).Basis(0).MinWidth(0).Gap(2).Children(func() {
						uiText(c.Key("cf-all-label"), a.L.T("convfind.all")).FontSize(t.SM).FontWeight(700)
						uiText(c.Key("cf-all-help"), a.L.T("convfind.all.help")).FontSize(t.XS).TextColor(t.InkMuted)
					})
					flipped = a.switchControl(c, "convfind-all", a.L.T("convfind.all"), &cf.all)
				})
				if flipped || cf.all != all {
					cf.sent, cf.hits, cf.more, cf.at = "", nil, false, 0
					cf.focus = true
				}
			}
			listH := max(160, min(460, h-sheetTop(c)-160))
			switch {
			case q == "":
				uiText(c.Key("cf-hint"), a.L.T("convfind.hint")).FontSize(t.SM).TextColor(t.InkMuted).Padding(t.S2, 0, 0, 0)
			case cf.loading && len(cf.hits) == 0:
				uiText(c.Key("cf-looking"), a.L.T("convfind.looking")).FontSize(t.SM).TextColor(t.InkMuted).Padding(t.S2, 0, 0, 0)
			case !cf.loading && len(cf.hits) == 0 && cf.sent == q:
				ui.Column(c.Key("cf-none")).Gap(t.S1).Padding(t.S2, 0, 0, 0).Children(func() {
					uiText(c, a.L.T("convfind.none", q)).FontSize(t.MD).TextColor(t.Ink).SingleLine()
					hint := a.L.T("convfind.none.hint")
					if cf.backTo != "" {
						hint = a.L.T("convfind.back", a.whenOf(cf.backTo))
					}
					uiText(c, hint).FontSize(t.SM).TextColor(t.InkMuted)
				})
			}
			if len(cf.hits) > 0 {
				ui.Scroll(c.Key("cf-list")).MaxHeight(listH).Children(func() {
					ui.Column(c).Gap(1).Children(func() {
						for i := range cf.hits {
							a.convFindRow(c, cf.hits[i], q, i == min(cf.at, len(cf.hits)-1), func() { a.openConvHit(cf.hits[i]) })
						}
						if cf.more && !cf.loading {
							ui.Row(c.Key("cf-more-row")).Padding(t.S3, t.S3, t.S1, t.S3).Children(func() {
								if a.quietButton(c, "cf-more", a.L.T("convfind.more"), "", false, 0) {
									a.convFindMore()
								}
							})
						}
						if cf.backTo != "" && !cf.loading {
							uiText(c.Key("cf-back"), a.L.T("convfind.back", a.whenOf(cf.backTo))).FontSize(t.SM).TextColor(t.InkMuted).Padding(t.S2, t.S3)
						}
						if cf.loading {
							uiText(c.Key("cf-more-wait"), a.L.T("convfind.looking")).FontSize(t.XS).TextColor(t.InkMuted).Padding(t.S2, t.S3)
						}
					})
				})
			}
		})
	})
	if !cf.open {
		if cf.opened && !cf.landing {
			a.ToLatest()
		}
		cf.opened, cf.landing = false, false
	}
}

// convFindRow is one hit: who and when, then its line with the words marked.
func (a *App) convFindRow(c *ui.Context, h protocol.ConvFindHit, q string, on bool, pick func()) {
	t := a.T
	row := ui.Row(c.Key(fmt.Sprintf("cfrow:%s:%d", h.Partner, h.Seq))).Gap(t.S3).Padding(t.S2+2, t.S3).Radius(t.RadiusMD).
		Cursor(ui.CursorPointer).Role(ui.RoleListItem).AccessSelected(on).Label(a.convFindWho(h) + " " + h.Snippet)
	if on || row.Hovered() {
		row.Background(t.Sunken)
	}
	if on {
		row.ScrollIntoView()
	}
	row.Children(func() {
		ui.Column(c).Grow(1).MinWidth(0).Gap(2).Children(func() {
			ui.Row(c.Key("meta")).Gap(t.S2 + 2).AlignItems(ui.Center).Children(func() {
				uiText(c.Key("who"), a.convFindWho(h)).FontSize(t.SM).FontWeight(700).TextColor(t.Ink).SingleLine()
				uiText(c.Key("when"), a.whenOf(h.TS)).FontSize(t.XS).TextColor(t.InkMuted).SingleLine()
			})
			ui.RichText(c, a.pastMarked(h.Snippet, pastTerms(q), false)...).SingleLine()
		})
	})
	if row.Clicked() {
		pick()
	}
}
