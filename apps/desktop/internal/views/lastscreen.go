package views

import (
	"encoding/json"

	"github.com/wey-gu/ducter/apps/desktop/internal/theme"
)

// shown reports whether there is a home's screen to draw: its own answer, or the last one kept (D1172).
func (a *App) shown() bool { return a.S.Welcomed || a.fromKept }

// RestoreScreen draws the last screen this Mac kept, before any socket: the conversation, the partners
// with their own figures, and Tasks. The hello then asks only for what is newer. Nothing is sent for
// what it shows until the home says welcome.
func (a *App) RestoreScreen() {
	if a.LastScreen == nil {
		return
	}
	frames := a.LastScreen.Load(a.PartnerFor())
	if len(frames) == 0 {
		return
	}
	for _, f := range frames {
		a.S.Apply(f)
	}
	a.S.Welcomed = false
	a.fromKept = true
	a.keptFigures()
	a.followUserLanguage()
}

// keptFigures puts the partners' own figures in from this Mac's files, in time for the first frame.
func (a *App) keptFigures() {
	home, ok := a.figHome()
	if !ok {
		return
	}
	dir := a.figKeptDir(home)
	if dir == "" {
		return
	}
	for _, f := range a.figuresToHave() {
		sig, _ := json.Marshal(f)
		if was := loadKeptFigure(dir, f, string(sig)); was != nil && !theme.IsCustomFigure(f.Slug) {
			_ = theme.SetCustomFigure(customOf(f), was)
		}
	}
}
