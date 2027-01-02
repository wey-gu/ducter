package views

import (
	"context"
	"strconv"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/media"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// D286: a file in the conversation, drawn as the thing it is (filecard.tsx
// on the web). A card is a clay sheet: its badge (a little page whose band
// is the family's colour and says the extension: PDF, TS, DOCX), its name,
// its size and its pages once known, and Open; above that, where the file
// has one, a glimpse of it: a PDF's first page on white paper, or code's
// and text's first lines. D1180: a page (HTML) is a picture of itself, a
// change the files it touches, an archive what's inside (the home's look),
// and several papers in one message are one card with a row each. A
// glimpse is made once, off the UI thread, and kept by the file's id.

// glimpse is what a card shows of its file, once made.
type glimpse struct {
	loading, done bool
	lines         []string
	page          *ui.Bitmap
	pages         int
	title         string     // D567: a report's title, its lines its words
	rows          [][]string // a table's first rows
	look          protocol.FileLook
	// head is the file's first bytes as the card fetched them: opening it shows them at once
	// (the whole of a small file), never a second wait for what is already here.
	head []byte
	used uint64 // the frame that last drew it (boundGlimpses)
}

// glimpseBytes is what a card fetches of a text: a small file whole, so Open is instant.
const glimpseBytes = 16 * 1024

// glimpseWhole is the most a card fetches whole (D1093, the home's FILE_INLINE_MAX): an HTML page
// or a report this small opens from what its card already holds.
const glimpseWhole = 384 * 1024

func glimpseLimit(ref protocol.MediaRef) int64 {
	if ref.Bytes > 0 && ref.Bytes <= glimpseWhole {
		return ref.Bytes
	}
	return glimpseBytes
}

// glimpseLines is how many first lines a code card shows.
const glimpseLines = 7

// cardWidth is a file card's width in points.
const cardWidth = 352

// glimpseKindOf is what a card shows above its line: "pdf", "doc" (a
// report's rendered start, D567), "table" (its first rows), "code", a look
// (D1180: "page", "changes", "archive") or "".
func glimpseKindOf(ref protocol.MediaRef) string {
	if ref.Pages != nil { // D439: an Office file shown with its PDF
		return "pdf"
	}
	if k := ref.LookKind(); k != "" { // D1180: the home says what these are
		return k
	}
	switch ref.Family() {
	case protocol.FamPDF:
		return "pdf"
	case protocol.FamCode, protocol.FamText, protocol.FamSheet:
		switch ref.FileView() {
		case protocol.FileMarkdown:
			return "doc"
		case protocol.FileTable:
			return "table"
		case protocol.FileText:
			return "code"
		}
	}
	return ""
}

// glimpseOf makes a card's glimpse once (off the UI thread) and keeps it.
func (a *App) glimpseOf(ref protocol.MediaRef) *glimpse {
	m := a.med()
	if m.glimpses == nil {
		m.glimpses = map[string]*glimpse{}
	}
	if g := m.glimpses[ref.ID]; g != nil {
		g.used = a.frames
		return g
	}
	g := &glimpse{loading: true, used: a.frames}
	m.glimpses[ref.ID] = g
	kind := glimpseKindOf(ref)
	if a.Media == nil || kind == "" {
		g.loading, g.done = false, true
		return g
	}
	home := a.Media.Home()
	var lines []string
	var page *ui.Bitmap
	var title string
	var rows [][]string
	pages := 0
	var head []byte
	var look protocol.FileLook
	a.later(func() {
		switch kind {
		case protocol.LookPage, protocol.LookChanges, protocol.LookArchive:
			l, err := home.Look(context.Background(), ref.Path())
			if err != nil {
				return
			}
			look, title, lines = l, l.Title, l.Lines
			if l.Pic != nil {
				if b, err := home.Fetch(context.Background(), l.Pic.Path()); err == nil {
					if img, err := media.Decode(b); err == nil {
						page = ui.NewBitmap(img)
					}
				}
			}
			// A small one is here whole, so Open is instant (D1093).
			if kind != protocol.LookArchive && ref.Bytes > 0 && ref.Bytes <= glimpseWhole {
				head, _ = home.FetchHead(context.Background(), ref.Path(), ref.Bytes)
			}
		case "doc", "table":
			data, err := home.FetchHead(context.Background(), ref.Path(), glimpseLimit(ref))
			if err != nil {
				return
			}
			head = data
			text, _ := protocol.ViewText(data, ref.Bytes)
			if kind == "doc" {
				title, lines = protocol.DocGlimpse(text, 3)
				return
			}
			rows, _ = protocol.ParseTable(text, protocol.TableSep(ref.Name), 5)
			for i, r := range rows {
				rows[i] = r[:min(len(r), 4)]
			}
		case "code":
			data, err := home.FetchHead(context.Background(), ref.Path(), glimpseLimit(ref))
			if err != nil {
				return
			}
			head = data
			text, _ := protocol.ViewText(data, ref.Bytes)
			for i, l := range strings.Split(text, "\n") {
				if i >= glimpseLines {
					break
				}
				lines = append(lines, strings.ReplaceAll(l, "\t", "  "))
			}
		case "pdf":
			src := ref
			if pages, ok := ref.PagesRef(); ok { // D439
				src = pages
			}
			data, err := home.Fetch(context.Background(), src.Path())
			if err != nil {
				return
			}
			doc, err := media.OpenPDF(data)
			if err != nil {
				return
			}
			defer doc.Close()
			pages = doc.Pages()
			if img, err := doc.Render(1, 2*(cardWidth-36)); err == nil {
				page = ui.NewBitmap(img)
			}
		}
	}, func() {
		g.loading, g.done = false, true
		g.lines, g.page, g.pages, g.title, g.rows, g.head, g.look = lines, page, pages, title, rows, head, look
		a.boundGlimpses()
	})
	return g
}

// drawBadge is a file's badge (FileBadge on the web, a 32 × 40 box): a
// small page with a folded corner, the family's mark on it and its band
// at the foot; the extension is written over the band by fileBadge.
func drawBadge(fam string, col, paper, edge ui.Color) func(p *ui.Painter, r ui.Rect) {
	return func(p *ui.Painter, r ui.Rect) {
		s := min(r.W/32, r.H/40)
		ox, oy := r.X+(r.W-32*s)/2, r.Y+(r.H-40*s)/2
		pt := func(x, y float32) (float32, float32) { return ox + x*s, oy + y*s }
		var pg ui.Path
		pg.MoveTo(pt(7, 2.5)).LineTo(pt(20.5, 2.5)).LineTo(pt(28, 10)).LineTo(pt(28, 35.5)).
			QuadTo(ox+28*s, oy+37.5*s, ox+26*s, oy+37.5*s).LineTo(pt(7, 37.5)).
			QuadTo(ox+5*s, oy+37.5*s, ox+5*s, oy+35.5*s).LineTo(pt(5, 4.5)).
			QuadTo(ox+5*s, oy+2.5*s, ox+7*s, oy+2.5*s).Close()
		p.FillPath(&pg, paper)
		p.StrokePath(&pg, 1.4*s, edge)
		var fold ui.Path
		fold.MoveTo(pt(20.5, 2.5)).LineTo(pt(20.5, 8)).QuadTo(ox+20.5*s, oy+10*s, ox+22.5*s, oy+10*s).LineTo(pt(28, 10))
		p.StrokePath(&fold, 1.4*s, edge)
		var band ui.Path
		band.MoveTo(pt(5, 26.5)).LineTo(pt(28, 26.5)).LineTo(pt(28, 35.5)).
			QuadTo(ox+28*s, oy+37.5*s, ox+26*s, oy+37.5*s).LineTo(pt(7, 37.5)).
			QuadTo(ox+5*s, oy+37.5*s, ox+5*s, oy+35.5*s).Close()
		p.FillPath(&band, col)
		var mk ui.Path
		switch fam {
		case protocol.FamPDF:
			mk.MoveTo(pt(10, 11)).LineTo(pt(22, 11)).LineTo(pt(22, 17)).LineTo(pt(10, 17)).Close()
			mk.MoveTo(pt(10, 21)).LineTo(pt(22, 21))
		case protocol.FamCode:
			mk.MoveTo(pt(13, 11.5)).LineTo(pt(9.5, 15.5)).LineTo(pt(13, 19.5))
			mk.MoveTo(pt(19, 11.5)).LineTo(pt(22.5, 15.5)).LineTo(pt(19, 19.5))
		case protocol.FamDoc, protocol.FamText:
			mk.MoveTo(pt(10, 11)).LineTo(pt(22, 11)).MoveTo(pt(10, 15.5)).LineTo(pt(22, 15.5)).MoveTo(pt(10, 20)).LineTo(pt(18, 20))
		case protocol.FamSheet:
			mk.MoveTo(pt(10, 10.5)).LineTo(pt(22, 10.5)).LineTo(pt(22, 21.5)).LineTo(pt(10, 21.5)).Close()
			mk.MoveTo(pt(10, 14.2)).LineTo(pt(22, 14.2)).MoveTo(pt(10, 17.8)).LineTo(pt(22, 17.8)).MoveTo(pt(15, 10.5)).LineTo(pt(15, 21.5))
		case protocol.FamSlides:
			mk.MoveTo(pt(9.5, 11)).LineTo(pt(22.5, 11)).LineTo(pt(22.5, 19)).LineTo(pt(9.5, 19)).Close()
			mk.MoveTo(pt(16, 19)).LineTo(pt(16, 22.2)).MoveTo(pt(13.5, 22.2)).LineTo(pt(18.5, 22.2))
		case protocol.FamArchive:
			for _, y := range []float32{7.5, 11.5, 15.5} {
				mk.MoveTo(pt(16, y)).LineTo(pt(16, y+2))
			}
			mk.MoveTo(pt(14.5, 19.5)).LineTo(pt(17.5, 19.5)).LineTo(pt(17.5, 22.5)).LineTo(pt(14.5, 22.5)).Close()
		case protocol.FamAudio:
			for _, b := range [][3]float32{{10.5, 14.5, 17.5}, {13.5, 11.5, 20.5}, {16.5, 13, 19}, {19.5, 10.5, 21.5}, {22.5, 14, 18}} {
				mk.MoveTo(pt(b[0], b[1])).LineTo(pt(b[0], b[2]))
			}
		case protocol.FamVideo:
			mk.MoveTo(pt(13.5, 11.2)).LineTo(pt(13.5, 20.8)).LineTo(pt(21.5, 16)).Close()
		case protocol.FamPicture:
			mk.MoveTo(pt(9.5, 21)).LineTo(pt(14, 16)).LineTo(pt(17, 19)).LineTo(pt(19.2, 16.8)).LineTo(pt(22.5, 21))
		default:
			mk.Circle(ox+16*s, oy+15.5*s, 1.2*s)
		}
		p.StrokePath(&mk, 1.6*s, col)
	}
}

// fileBadge is a file's badge, w points wide (and 1.25 w tall).
func (a *App) fileBadge(c *ui.Context, ref protocol.MediaRef, w float32) {
	t := a.T
	fam := ref.Family()
	col := t.Family[fam]
	if col == (ui.Color{}) {
		col = t.Family[protocol.FamOther]
	}
	h := w * 1.25
	ext := ref.Badge()
	ui.Box(c).Size(w, h).Shrink(0).AccessHidden(true).Draw(drawBadge(fam, col, t.Surface, t.Line2)).Children(func() {
		if ext == "" {
			return
		}
		fs := w * 0.24
		if len(ext) > 3 {
			fs = w * 0.2
		}
		uiText(c, ext).Absolute().Left(0).Top(h * 0.66).Width(w * 1.03).Height(h * 0.28).FontSize(fs).FontWeight(800).
			TextColor(t.FamilyOn).TextAlign(ui.Center).SingleLine()
	})
}

// fileCard is a file in a message or a report (D239, D286): its glimpse
// over its line (badge, name, size and pages, Open). The whole card is a
// clay button; it opens the file inside Ducter, the viewer growing out of
// it (never the home's address).
func (a *App) fileCard(c *ui.Context, ref *protocol.MediaRef) { a.fileCardIn(c, ref, false, false) }

// fileCardIn is a card alone, or one of a set's (D1180): on the set's own
// sheet, with no ledge of its own, and after the first its row alone.
func (a *App) fileCardIn(c *ui.Context, ref *protocol.MediaRef, inSet, row bool) {
	t := a.T
	name := firstNonEmpty(ref.Name, a.L.T("media.file"))
	g := a.glimpseOf(*ref)
	kind := glimpseKindOf(*ref)
	if row || (g.done && g.page == nil && len(g.lines) == 0 && g.title == "" && len(g.rows) == 0 && len(g.look.Files) == 0) {
		kind = "" // a glimpse that couldn't be made leaves the card plain
	}
	if kind == protocol.LookPage && g.done && g.page == nil {
		kind = "doc" // no browser there to draw it: the page's first words, never its code
	}
	card := ui.Column(c.Key("file:" + ref.ID)).Width(cardWidth).MaxWidth(cardWidth).Shrink(1).
		Radius(t.RadiusMD).Background(t.Surface).Clip().Role(ui.RoleButton).Label(a.L.T("media.fileOpen", name)).Cursor(ui.CursorPointer).Focusable()
	if inSet {
		// The set's sheet has the ledge; a part of it only tints under the hand.
		card.Radius(0)
		if card.Pressed() {
			card.Background(t.Sunken)
		} else if card.Hovered() {
			card.Background(t.SurfaceRaised)
		}
	} else {
		lift, sink := t.Raised.Y-1, float32(0)
		if card.Pressed() {
			lift, sink = 1, t.Raised.Y-2
		} else if card.Hovered() {
			card.Background(t.SurfaceRaised)
		}
		card.Shadow(0, lift, 0, 0, t.Raised.Color).AnimatePose(ui.Pose{Y: sink}, t.Snappy)
	}
	open := card.Clicked()
	// D578: it drags out as the file, and right-click has Open, Save a copy and Show in Finder.
	a.fileDrag(card, *ref)
	a.fileMenu(c, card, *ref)
	card.Children(func() {
		switch kind {
		case protocol.LookPage:
			// D1180: the page itself, its top, edge to edge. Nothing of it runs here.
			ui.Box(c.Key("pv")).Height(cardWidth / 2).Background(t.Sunken).Clip().Children(func() {
				if g.page != nil {
					img := ui.Image(c.Key("pg"), g.page).Fill().Fit(ui.Cover).ObjectPosition(0.5, 0).AccessHidden(true)
					if !c.Preferences().ReduceMotion {
						img.Opacity(img.Animate("fade", 1, t.EnterDur))
					}
				}
			})
		case protocol.LookChanges, protocol.LookArchive:
			a.listGlimpse(c, g)
		case "pdf":
			ui.Box(c.Key("pv")).Height(144).Background(t.Sunken).Padding(12, 18, 0, 18).Clip().Children(func() {
				paper := ui.Box(c).Fill().Background(t.PDFPage).Radius(4, 4, 0, 0).Shadow(0, 0, 0, 1, t.LineSoft).Clip()
				if g.page != nil {
					paper.Children(func() {
						img := ui.Image(c.Key("pg"), g.page).Width(cardWidth-36).Fill().Fit(ui.Cover).ObjectPosition(0.5, 0).AccessHidden(true)
						if !c.Preferences().ReduceMotion {
							img.Opacity(img.Animate("fade", 1, t.EnterDur))
						}
					})
				}
			})
		case "code":
			ui.Column(c.Key("pv")).Height(112).Background(t.Sunken).Padding(10, 14, 0, 14).Gap(2).Clip().Children(func() {
				if len(g.lines) == 0 {
					for _, w := range []float32{0.72, 0.54, 0.86, 0.4, 0.64} {
						ui.Box(c).Height(9).Width((cardWidth-28)*w).Radius(4).Background(t.LineSoft).Margin(4, 0, 3, 0)
					}
					return
				}
				// A line longer than the card fades out at its right edge, as
				// the glimpse fades at its foot: never cut with "…" (D567).
				fade := ui.LinearGradient{Angle: 90, Stops: []ui.GradientStop{{Color: ui.RGB(0, 0, 0), At: 0}, {Color: ui.RGB(0, 0, 0), At: 0.9}, {Color: ui.Transparent, At: 1}}}
				for i, l := range g.lines {
					col := t.InkSoft
					if i >= glimpseLines-2 {
						col = t.InkSoft.Alpha(0.55 - 0.2*float32(i-(glimpseLines-2)))
					}
					uiText(c, l+" ").Font(t.Mono).FontSize(11.5).TextColor(col).SingleLine().Ellipsis(" ").MinWidth(0).AlignSelf(ui.Stretch).MaskLinearGradient(fade)
				}
			})
		case "doc":
			// D567: a report's start as it reads: the top of the viewer's own
			// paper on the sunken ground (as a PDF's first page sits), its
			// title in the heading face, a line or two of its words, fading
			// at the paper's foot. Never its marks, never monospace.
			ui.Box(c.Key("pv")).Height(112).Background(t.Sunken).Padding(12, 18, 0, 18).Clip().Children(func() {
				ui.Column(c).Fill().Background(t.Bg).Radius(6, 6, 0, 0).Shadow(0, 0, 0, 1, t.LineSoft).Padding(12, 16, 0, 16).Gap(5).Clip().Children(func() {
					if !g.done {
						ui.Box(c).Height(12).Width((cardWidth-68)*0.7).Radius(4).Background(t.LineSoft).Margin(2, 0, 4, 0)
						for _, w := range []float32{0.88, 0.64} {
							ui.Box(c).Height(8).Width((cardWidth-68)*w).Radius(4).Background(t.LineSoft).Margin(3, 0, 3, 0)
						}
						return
					}
					if g.title != "" {
						uiText(c, keepClauses(g.title)).Font(t.Display).FontSize(t.MD).FontWeight(800).LineHeight(1.3).TextColor(t.Ink).MaxLines(2).Shrink(0)
					}
					for _, l := range g.lines {
						uiText(c, l).FontSize(t.XS).LineHeight(1.55).TextColor(t.InkSoft).MaxLines(2).Shrink(0)
					}
				})
				ui.Box(c).Absolute().Left(18).Right(18).Bottom(0).Height(26).
					LinearGradient(ui.LinearGradient{From: t.Bg.Alpha(0), To: t.Bg, Angle: 180})
			})
		case "table":
			// A table's first rows, its head in ink.
			ui.Column(c.Key("pv")).Height(99).Background(t.Sunken).Padding(8, 10, 0, 10).Clip().Children(func() {
				n := 1
				for _, r := range g.rows {
					n = max(n, len(r))
				}
				w := (cardWidth - 20) / float32(n)
				for i, r := range g.rows {
					ui.Row(c).BorderWidth(0, 0, 1, 0).BorderColor(t.LineSoft).Children(func() {
						for k := 0; k < n; k++ {
							s := ""
							if k < len(r) {
								s = r[k]
							}
							weight, col := 400, t.InkSoft
							if i == 0 {
								weight, col = 800, t.Ink
							}
							uiText(c, s).FontSize(t.XS).FontWeight(weight).TextColor(col).SingleLine().Width(w).Padding(3, 6).Shrink(0)
						}
					})
				}
				ui.Box(c).Absolute().Left(0).Right(0).Bottom(0).Height(33).
					LinearGradient(ui.LinearGradient{From: t.Sunken.Alpha(0), To: t.Sunken, Angle: 180})
			})
		}
		ui.Row(c).Gap(t.S3).AlignItems(ui.Center).Padding(t.S2+2, t.S3+2, t.S2+2, t.S3).Children(func() {
			a.fileBadge(c, *ref, 30)
			ui.Column(c).Grow(1).MinWidth(0).Gap(2).Children(func() {
				uiText(c, name).FontSize(t.SM).FontWeight(700).TextColor(t.Ink).SingleLine().MinWidth(0).Shrink(1).Tooltip(name)
				pages := ""
				if g.pages > 0 {
					pages = a.L.T("file.pages", g.pages)
				}
				a.facts(c, t.XS, t.InkMuted, protocol.SizeWords(ref.Bytes), pages, a.filesWord(g.look)) // D291
			})
			uiText(c, a.L.T("media.open")).FontSize(t.SM).FontWeight(800).TextColor(t.InkSoft).Shrink(0)
		})
	})
	if g.loading && a.Win != nil {
		c.After(120 * time.Millisecond)
	}
	if open {
		a.OpenFile(*ref, card.Bounds())
	}
}

// listFiles is how many files a card names before the rest is a number.
const listFiles = 4

// filesWord is how many files a change touches or an archive holds.
func (a *App) filesWord(l protocol.FileLook) string {
	switch {
	case len(l.Files) == 0:
		return ""
	case l.N == 1:
		return a.L.T("file.files.one")
	}
	return a.L.T("file.files", l.N)
}

// listGlimpse (D1180): a change is the files it touches with the lines it
// adds and takes away; an archive is what's inside. The folder is quiet,
// the name in ink, the figures lined up at the end.
func (a *App) listGlimpse(c *ui.Context, g *glimpse) {
	t := a.T
	ui.Column(c.Key("pv")).Background(t.Sunken).Padding(10, 14).Gap(4).AccessHidden(true).Children(func() {
		if !g.done {
			for _, w := range []float32{0.68, 0.52, 0.6} {
				ui.Row(c).Height(20).AlignItems(ui.Center).Children(func() {
					ui.Box(c).Height(9).Width((cardWidth - 28) * w).Radius(4).Background(t.LineSoft)
				})
			}
			return
		}
		figure := func(s string, col ui.Color, w float32) {
			uiText(c, s).FontSize(t.XS).FontWeight(600).FontFeatures("tnum").TextColor(col).MinWidth(w).TextAlign(ui.End).SingleLine().Shrink(0)
		}
		l := g.look
		for i, f := range l.Files {
			if i == listFiles {
				break
			}
			ui.Row(c.Key(i)).Height(20).AlignItems(ui.Center).Gap(t.S3).Children(func() {
				cut := strings.LastIndexByte(f.Path, '/') + 1
				ui.Row(c).Grow(1).MinWidth(0).Children(func() {
					if cut > 0 {
						uiText(c, f.Path[:cut]).FontSize(t.XS).TextColor(t.InkMuted).SingleLine().Ellipsis("…").MinWidth(0).Shrink(1)
					}
					uiText(c, f.Path[cut:]).FontSize(t.XS).FontWeight(700).TextColor(t.Ink).SingleLine().Shrink(0).MaxWidth(cardWidth - 120)
				})
				if l.Kind == protocol.LookArchive {
					figure(protocol.SizeWords(f.Bytes), t.InkMuted, 0)
					return
				}
				ui.Row(c).Gap(t.S2).Shrink(0).Children(func() {
					if f.Add > 0 || f.Del == 0 {
						figure("+"+strconv.Itoa(f.Add), t.AddedInk, 0)
					}
					if l.Del > 0 { // the second's place is kept, so the list's figures line up
						del := ""
						if f.Del > 0 {
							del = "−" + strconv.Itoa(f.Del)
						}
						figure(del, t.DeletedInk, 28)
					}
				})
			})
		}
		if more := l.N - min(listFiles, len(l.Files)); more > 0 {
			ui.Row(c.Key("more")).Height(20).AlignItems(ui.Center).Children(func() {
				uiText(c, a.L.T("file.more", more)).FontSize(t.XS).TextColor(t.InkMuted)
			})
		}
	})
}

// isPaper: files to look at keep a card each (a page, a PDF, a video, a
// sound); the rest are papers (D1180).
func isPaper(ref protocol.MediaRef) bool {
	switch glimpseKindOf(ref) {
	case protocol.LookPage, "pdf":
		return false
	}
	fam := ref.Family()
	return fam != protocol.FamVideo && fam != protocol.FamAudio
}

// fileGroups is a message's files as its cards (filecard.tsx): two papers
// or more are one set, standing where the first one was, a report leading.
func fileGroups(files []protocol.MediaRef) [][]protocol.MediaRef {
	var papers []protocol.MediaRef
	lead := -1
	for _, f := range files {
		if isPaper(f) {
			if lead < 0 && glimpseKindOf(f) == "doc" {
				lead = len(papers)
			}
			papers = append(papers, f)
		}
	}
	var out [][]protocol.MediaRef
	if len(papers) < 2 {
		for _, f := range files {
			out = append(out, []protocol.MediaRef{f})
		}
		return out
	}
	if lead > 0 {
		l := papers[lead]
		papers = append([]protocol.MediaRef{l}, append(append([]protocol.MediaRef{}, papers[:lead]...), papers[lead+1:]...)...)
	}
	placed := false
	for _, f := range files {
		switch {
		case !isPaper(f):
			out = append(out, []protocol.MediaRef{f})
		case !placed:
			out, placed = append(out, papers), true
		}
	}
	return out
}

// fileSet is several papers of one message on one clay sheet: the first
// with its glimpse, then a row each, a hairline between.
func (a *App) fileSet(c *ui.Context, files []protocol.MediaRef) {
	if len(files) == 1 {
		a.fileCard(c, &files[0])
		return
	}
	t := a.T
	ui.Column(c.Key("file-set:"+files[0].ID)).Width(cardWidth).MaxWidth(cardWidth).Shrink(1).Radius(t.RadiusMD).Background(t.Surface).Clip().
		Shadow(0, t.Raised.Y-1, 0, 0, t.Raised.Color).Children(func() {
		for i := range files {
			if i > 0 {
				ui.Box(c.Key("hair:" + files[i].ID)).Height(1).Background(t.LineSoft)
			}
			a.fileCardIn(c, &files[i], true, i > 0)
		}
	})
}

// sendingFileCard is a file of the person's own message on its way (D259):
// the same card, a calm bar where Open will be; once it lands, the card
// itself.
func (a *App) sendingFileCard(c *ui.Context, x *attach) {
	if x.ref != nil {
		a.fileCard(c, x.ref)
		return
	}
	t := a.T
	ref := attRef(x)
	ui.Row(c.Key("sending:"+x.key)).Gap(t.S3).AlignItems(ui.Center).Padding(t.S2+2, t.S3+2, t.S2+2, t.S3).Width(cardWidth).MaxWidth(cardWidth).Shrink(1).
		Radius(t.RadiusMD).Background(t.Surface).Shadow(0, t.Raised.Y-1, 0, 0, t.Raised.Color).Label(x.name).Children(func() {
		a.fileBadge(c, ref, 30)
		ui.Column(c).Grow(1).MinWidth(0).Gap(2).Children(func() {
			uiText(c, x.name).FontSize(t.SM).FontWeight(700).TextColor(t.Ink).SingleLine().MinWidth(0).Shrink(1).Tooltip(x.name)
			if x.failed() {
				uiText(c, a.L.T("media.failed")).FontSize(t.XS).FontWeight(700).TextColor(t.Failed.Ink)
			} else {
				uiText(c, protocol.SizeWords(int64(len(x.file)))).FontSize(t.XS).TextColor(t.InkMuted)
			}
		})
		if !x.failed() {
			a.calmBar(c, 44, x.progress, t.Family[ref.Family()])
			if a.Win != nil {
				c.After(120 * time.Millisecond)
			}
		}
	})
}

// calmBar is the calm bar a file goes up under (D286): a track, the part sent.
func (a *App) calmBar(c *ui.Context, w float32, frac float64, col ui.Color) {
	t := a.T
	if col == (ui.Color{}) {
		col = t.Ink
	}
	f := float32(max(0.04, min(1, frac)))
	ui.Box(c).Size(w, 4).Radius(2).Background(t.Line).Clip().Shrink(0).Children(func() {
		ui.Box(c).Size(w*f, 4).Radius(2).Background(col)
	})
}
