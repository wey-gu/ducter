package views

import (
	"fmt"
	"image"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/client"
	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// D1166: whatever a pointer lights up has round corners. squareHovers hovers every pressable thing
// at least 160 wide in the window and names each whose lit area reaches a square corner: what
// changed on screen is compared with the picture at rest, so it holds for any view, however it draws.
// A row the window cuts is left out: the window's edge is no corner of its own.
func squareHovers(tt *ui.Tester, h float32) (seen int, square []string) {
	tt.Move(-50, -50)
	tt.Frame()
	tt.Advance(2 * time.Second)
	tt.Frame()
	rest := tt.Image()
	at := map[image.Rectangle]bool{}
	for _, n := range tt.AccessAll() {
		switch n.Role {
		case ui.RoleLink, ui.RoleButton, ui.RoleTab, ui.RoleRadio, ui.RolePopUpButton, ui.RoleMenuItem, ui.RoleOption:
		default:
			continue
		}
		b := n.Bounds
		r := image.Rect(int(b.X), int(b.Y), int(b.X+b.W), int(b.Y+b.H))
		if b.W < 160 || b.H < 24 || b.H > 160 || b.Y < 0 || b.Y+b.H > h-4 || at[r] {
			continue
		}
		at[r] = true
		tt.Move(b.X+b.W/2, b.Y+b.H/2)
		tt.Frame()
		tt.Advance(200 * time.Millisecond) // the fill is in; a tooltip isn't yet
		tt.Frame()
		if lit, ok := litArea(rest, tt.Image(), r.Inset(-12)); ok {
			seen++
			if lit.square {
				square = append(square, fmt.Sprintf("%q lights %v", n.Name, lit.r))
			}
		}
		tt.Move(-50, -50)
		tt.Frame()
		tt.Advance(400 * time.Millisecond)
		tt.Frame()
	}
	return seen, square
}

type litFill struct {
	r      image.Rectangle
	square bool
}

// litArea is the box of what changed near a row, and whether all it changed reaches the box's very
// corners. A change that doesn't fill its box's edges (words, an underline) is no fill.
func litArea(a, b *image.RGBA, near image.Rectangle) (litFill, bool) {
	near = near.Intersect(a.Bounds())
	changed := func(x, y int) bool { return a.RGBAAt(x, y) != b.RGBAAt(x, y) }
	box := image.Rectangle{}
	for y := near.Min.Y; y < near.Max.Y; y++ {
		for x := near.Min.X; x < near.Max.X; x++ {
			if changed(x, y) {
				box = box.Union(image.Rect(x, y, x+1, y+1))
			}
		}
	}
	if box.Dx() < 120 || box.Dy() < 20 {
		return litFill{}, false
	}
	full := 0
	for y := box.Min.Y; y < box.Max.Y; y++ {
		if changed(box.Min.X+1, y) && changed(box.Max.X-2, y) {
			full++
		}
	}
	if full < box.Dy()/4 {
		return litFill{}, false
	}
	n := 0
	for _, p := range []image.Point{{box.Min.X, box.Min.Y}, {box.Max.X - 1, box.Min.Y}, {box.Min.X, box.Max.Y - 1}, {box.Max.X - 1, box.Max.Y - 1}} {
		if changed(p.X, p.Y) {
			n++
		}
	}
	return litFill{box, n > 0}, true
}

func TestHoverIsNeverSquare(t *testing.T) {
	const w, h = 1150, 2400
	still := ui.TesterOptions{Preferences: ui.Preferences{ReduceMotion: true}}
	total := 0
	walk := func(where string, app *App) {
		tt := ui.NewTesterWith(app.View, w, h, still)
		tt.Frame()
		tt.Frame()
		n, square := squareHovers(tt, h)
		total += n
		t.Logf("%s: %d lit", where, n)
		for _, s := range square {
			t.Errorf("%s: a square hover: %s", where, s)
		}
	}
	for _, tab := range settingsTabs {
		walk("settings "+tab, slabSettings(t, tab))
	}
	board := hoverBoard(t, i18n.ZH)
	board.Route = RouteOnHand
	walk("tasks", board)
	open := hoverBoard(t, i18n.ZH)
	open.OpenTask("t_work")
	walk("an opened task", open)
	past, _ := pastApp(t, i18n.ZH)
	past.OpenPast("")
	past.Receive(pastResult(pastItems(pastSeeds()), ""))
	walk("past", past)
	dev := slabSettings(t, TabHome)
	dev.Route = RouteDevices
	walk("devices", dev)
	if total < 40 {
		t.Fatalf("only %d hovers lit anything", total)
	}
}

// The same in the source, for what no test's window shows: an element filled while the pointer is on
// it either has a Radius of its own, or takes rowHover with its paddings (rowGround.in).
func TestHoverFillsAreRound(t *testing.T) {
	files, err := filepath.Glob("*.go")
	if err != nil || len(files) < 50 {
		t.Fatalf("the views: %d files, %v", len(files), err)
	}
	pointed := regexp.MustCompile(`(\w+)\.(?:Hovered|Pressed)\(\)`)
	shared := regexp.MustCompile(`a\.rowHover\(c, (\w+), (.*), [^,]+\)`)
	made := func(lines []string, i int, v string) string {
		re := regexp.MustCompile(`\b` + v + `\s*:?=\s*(ui|a)\.`)
		j := i
		for j > 0 && !re.MatchString(lines[j]) {
			j--
		}
		return strings.Join(lines[j:min(len(lines), i+8)], "\n")
	}
	hovers := 0
	for _, f := range files {
		if strings.HasSuffix(f, "_test.go") {
			continue
		}
		b, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		lines := strings.Split(string(b), "\n")
		for i, l := range lines {
			if m := shared.FindStringSubmatch(l); m != nil {
				hovers++
				if !strings.Contains(m[2], ".in(") && !strings.Contains(made(lines, i, m[1]), "Radius(") {
					t.Errorf("%s:%d: %s runs edge to edge: say its paddings, ground.in(padY, padX)", f, i+1, m[1])
				}
			}
			for _, m := range pointed.FindAllStringSubmatch(l, -1) {
				near := strings.Join(lines[i:min(len(lines), i+7)], "\n")
				if regexp.MustCompile(`\b`+m[1]+`\.Background\(`).MatchString(near) && !strings.Contains(made(lines, i, m[1]), "Radius(") {
					t.Errorf("%s:%d: %s lights up square: use rowHover with ground.in(padY, padX)", f, i+1, m[1])
				}
			}
		}
	}
	if hovers < 20 {
		t.Fatalf("only %d shared hovers found: the pattern no longer reads them", hovers)
	}
}

// DUCTER_SLAB_SHOTS=<dir> writes rows of each kind with the pointer on them, light and dark.
func TestRowSlabShots(t *testing.T) {
	dir := os.Getenv("DUCTER_SLAB_SHOTS")
	if dir == "" {
		t.Skip("DUCTER_SLAB_SHOTS=<dir>")
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	for _, dark := range []bool{false, true} {
		paper := map[bool]string{false: "light", true: "dark"}[dark]
		shot := func(name string, app *App, label string) {
			tt := ui.NewTesterWith(app.View, 1150, 900, ui.TesterOptions{Preferences: ui.Preferences{ReduceMotion: true}})
			tt.SetScale(2)
			tt.SetDark(dark)
			tt.Frame()
			tt.Advance(2 * time.Second)
			tt.Frame()
			for _, n := range tt.AccessAll() {
				if strings.Contains(n.Name, label) && n.Bounds.X > 250 && n.Bounds.W > 160 && n.Bounds.H > 24 && (n.Role == ui.RoleButton || n.Role == ui.RoleLink) {
					tt.Move(n.Bounds.X+n.Bounds.W/2, n.Bounds.Y+n.Bounds.H/2)
					break
				}
			}
			tt.Frame()
			tt.Advance(200 * time.Millisecond)
			tt.Frame()
			writePNG(t, filepath.Join(dir, name+"-"+paper+".png"), tt.Image())
		}
		shot("partners", slabSettings(t, TabPartner), "Dot")
		shot("partners-add", slabSettings(t, TabPartner), "Add a partner")
		shot("day", slabSettings(t, TabNotify), "What I looked at")
		shot("accounts", slabSettings(t, TabAccounts), "Slack")
		board := hoverBoard(t, i18n.ZH)
		board.Route = RouteOnHand
		shot("tasks", board, "用手机把 Ducter")
		board = hoverBoard(t, i18n.ZH)
		board.Route = RouteOnHand
		shot("tasks-needs", board, "改进 Mem")
	}
}

func slabSettings(t *testing.T, tab string) *App {
	t.Helper()
	app, _ := iaApp(t, i18n.EN)
	app.Status = client.Connected
	app.Receive(settingsFrame())
	app.Receive(protocol.ServerFrame{T: "devices", Devices: []protocol.DeviceView{entryHome(), haswell()}})
	app.Receive(protocol.ServerFrame{T: "partners", Partners: []protocol.PartnerInfo{{ID: "default", Name: "Ducter"}, {ID: "p-two", Name: "Dot", Figure: "bun"}, {ID: "p-three", Name: "Mei", Figure: "sprout"}}})
	acctFrames(app, "three")
	app.openTab(tab)
	return app
}
