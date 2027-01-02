package views

import (
	"context"
	"image"
	"image/draw"
	"math"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/media"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// What the window keeps of the pictures it shows (D1317). A picture a task
// shows comes as large as it was taken (a laptop's whole screen is 21 MB
// decoded) and is drawn in a tile of a few hundred points, so a tile holds it
// at the size it is drawn, the whole picture is held only while the viewer
// shows it or stands beside it, and both are let go past a bound. What is let
// go is read again from this Mac's shelf (media.Shelf).

const (
	// tilesHeld is the most bytes of tiles held; the ones on screen always stay.
	tilesHeld = 96 << 20
	// glimpsesHeld is the same for the file cards' first pages and words.
	glimpsesHeld = 48 << 20
	// tileRatio is how many pixels a point has on the sharpest Mac screen.
	tileRatio = 2
)

// tilePic is a picture held for its tile: halved as often as the largest tile
// it was asked for lets it.
type tilePic struct {
	pic
	halved     int
	srcW, srcH int
	used       uint64 // the frame that last drew it
	cost       int
	asked      bool // it came once: read again after it was let go, it doesn't fade in again
}

// halvings is how often a picture iw × ih can be halved and still have a pixel
// for each of the screen's in a tile w × h points it covers: the same count
// the toolkit draws it at (ui.Bitmap's levels).
func halvings(iw, ih int, w, h float32) int {
	if iw <= 0 || ih <= 0 || w <= 0 || h <= 0 {
		return 0
	}
	shrink := min(float64(iw)/float64(w*tileRatio), float64(ih)/float64(h*tileRatio))
	if shrink < 2 {
		return 0
	}
	return int(math.Log2(shrink))
}

// halved is img halved k times as the toolkit halves it: each pixel the
// average of the 2 × 2 it covers, an odd last row or column counting twice.
// So a tile made of it draws the pixels the whole picture drew.
func halved(img image.Image, k int) *image.RGBA {
	b := img.Bounds()
	src, ok := img.(*image.RGBA)
	if !ok || src.Stride != 4*b.Dx() || b.Min != (image.Point{}) {
		src = image.NewRGBA(image.Rect(0, 0, b.Dx(), b.Dy()))
		draw.Draw(src, src.Bounds(), img, b.Min, draw.Src)
	}
	for range k {
		iw, ih := src.Rect.Dx(), src.Rect.Dy()
		w, h := max(1, (iw+1)/2), max(1, (ih+1)/2)
		out := image.NewRGBA(image.Rect(0, 0, w, h))
		for y := range h {
			r0 := src.Pix[2*y*src.Stride:]
			r1 := src.Pix[min(2*y+1, ih-1)*src.Stride:]
			o := out.Pix[y*out.Stride:]
			for x := range w {
				x0, x1 := 8*x, 4*min(2*x+1, iw-1)
				for c := range 4 {
					o[4*x+c] = uint8((uint32(r0[x0+c]) + uint32(r0[x1+c]) + uint32(r1[x0+c]) + uint32(r1[x1+c]) + 2) / 4)
				}
			}
		}
		src = out
	}
	return src
}

// tilePicture is a picture for a tile w × h points, covered by it: fetched and
// decoded once, held at the size it is drawn.
func (a *App) tilePicture(ref *protocol.MediaRef, w, h float32) *pic {
	m := a.med()
	path := ref.ThumbPath()
	id := protocol.MediaID(path)
	p := m.tiles[id]
	if p == nil {
		p = &tilePic{}
		m.tiles[id] = p
	}
	p.used = a.frames
	switch {
	case p.loading || p.failed:
		return &p.pic
	case p.bmp != nil && (p.halved == 0 || halvings(p.srcW, p.srcH, w, h) >= p.halved):
		return &p.pic
	}
	// Not here, let go, or shown larger than it is held for: what is held stays until the larger one is here.
	p.loading = true
	if k := path[strings.IndexByte(path, '=')+1:]; protocol.KeyStale(k, a.Now()) {
		a.askKeys(id)
	}
	if a.Media == nil {
		p.loading, p.failed = false, true
		return &p.pic
	}
	home := a.Media.Home()
	var (
		bmp  *ui.Bitmap
		size image.Point
		k    int
		cost int
		err  error
	)
	held := a.rememberedPage(id)
	a.later(func() {
		data := held
		if data == nil {
			if data, err = home.Fetch(context.Background(), path); err != nil {
				return
			}
		}
		var img image.Image
		if img, err = media.Decode(data); err != nil {
			return
		}
		size = img.Bounds().Size()
		k = halvings(size.X, size.Y, w, h)
		small := halved(img, k)
		cost = len(small.Pix) * 4 / 3 // the toolkit's own smaller ones beside it
		bmp = ui.NewBitmap(small)
	}, func() {
		p.loading = false
		if err != nil {
			if p.bmp == nil {
				p.failed = true
			}
			a.keyMaybeOld(err, id)
			return
		}
		p.bmp, p.halved, p.srcW, p.srcH, p.cost = bmp, k, size.X, size.Y, cost
		if !p.asked {
			p.asked, p.at = true, a.Now()
		}
		a.boundTiles()
	})
	return &p.pic
}

// boundTiles lets the tiles drawn longest ago go while all of them are more
// than tilesHeld; never one drawn in this frame or the last.
func (a *App) boundTiles() {
	m := a.med()
	sum := 0
	for _, p := range m.tiles {
		sum += p.cost
	}
	for sum > tilesHeld {
		var old *tilePic
		for _, p := range m.tiles {
			if p.cost > 0 && p.used+1 < a.frames && (old == nil || p.used < old.used) {
				old = p
			}
		}
		if old == nil {
			return
		}
		sum -= old.cost
		old.bmp, old.cost, old.at = nil, 0, time.Time{}
	}
}

// boundGlimpses does the same for the file cards' glimpses.
func (a *App) boundGlimpses() {
	m := a.med()
	sum := 0
	for _, g := range m.glimpses {
		sum += g.cost()
	}
	for sum > glimpsesHeld {
		oldID, old := "", uint64(0)
		for id, g := range m.glimpses {
			if g.done && g.used+1 < a.frames && (oldID == "" || g.used < old) {
				oldID, old = id, g.used
			}
		}
		if oldID == "" {
			return
		}
		sum -= m.glimpses[oldID].cost()
		delete(m.glimpses, oldID)
	}
}

func (g *glimpse) cost() int {
	n := len(g.head)
	if g.page != nil {
		w, h := g.page.Size()
		n += 4 * w * h * 4 / 3
	}
	return n
}

// dropWhole lets go of the whole pictures no viewer asked for in the last
// frame: it asks for the one shown and the one on each side.
func (a *App) dropWhole() {
	for id, p := range a.med().pics {
		if !p.loading && p.used+1 < a.frames {
			delete(a.med().pics, id)
		}
	}
}
