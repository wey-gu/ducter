package views

// D1212 (design/backup.md): backups as this window sees them. The home's `/backup` door decides
// (internal/backup); here is which page its answer is and how it is said, pure and in one place, as the web's
// backup-words.ts, and what the person typed or opened, which lives only while the page is open.

import (
	"encoding/json"
	"math"
	"path"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/wey-gu/ducter/apps/desktop/internal/backup"
	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
	"github.com/wey-gu/ducter/apps/desktop/internal/store"
)

// BackupDoor is the home's backup door (backup.Client; a fake in tests).
type BackupDoor interface {
	State() backup.State
	Do(protocol.BackupVerb)
	Watch(on bool)
	Nudge()
}

// backupState is what was opened and typed on the page: gone when it closes.
type backupState struct {
	open string // "", "places", "folder", "bucket"
	shut string // the ended try that was put away
	form placeForm
	// pick is the place asked for last, to ask for it again beside another Ducter's.
	pick *protocol.PlacePick
	sure string // "", "new", "stop": asked in place
	what bool
	seed string // the try the form was filled from
	sent string // the verb on its way
	turn float32
}

// placeForm is what is typed for a folder or a bucket. The secret leaves its field as soon as it was heard;
// held keeps it in memory for another try, until the page closes or the key is refused.
type placeForm struct{ folder, address, bucket, id, secret, held string }

func (a *App) backupNow() backup.State {
	if a.Backup == nil {
		return backup.State{}
	}
	return a.Backup.State()
}

// backupKnown: this home keeps backups, and has said where they stand.
func (a *App) backupKnown() bool { return a.backupNow().Known }

// BackupTick takes what the door said, before each frame: a verb that was heard, and a page that closed.
func (a *App) BackupTick() {
	if a.Backup == nil {
		return
	}
	inPane := a.Route == RouteSettings && a.settings.tab == TabRun
	a.Backup.Watch(a.Route == RouteSettings || a.oh.sw)
	st, b := a.Backup.State(), &a.bk
	if a.mv.sub == "backup" && !st.Known {
		a.mv.sub = "" // another home now, or one without the door
	}
	if !inPane || a.mv.sub != "backup" {
		*b = backupState{}
		return
	}
	if b.sent == "" || st.Doing != "" {
		return
	}
	heard := st.Missed == ""
	if b.sent == "use" && heard {
		b.form.heard(st.View.Broke != nil && st.View.Broke.Why == "key_refused")
		b.open, b.shut = "", ""
	}
	b.sent = ""
}

// heard: the secret arrived, or was refused and is never offered again.
func (f *placeForm) heard(refused bool) {
	if s := strings.TrimSpace(f.secret); s != "" {
		f.held = s
	}
	f.secret = ""
	if refused {
		f.held = ""
	}
}

func (a *App) backupDo(v protocol.BackupVerb) {
	if a.Backup == nil || a.backupNow().Doing != "" {
		return
	}
	a.bk.sent = v.Do
	a.Backup.Do(v)
}

func (a *App) backupUse(p protocol.PlacePick, beside bool) {
	a.bk.pick = &p
	a.backupDo(protocol.BackupVerb{Do: "use", Place: &p, Beside: beside})
}

// ---------- words ----------

// bkT is a.L.T with each name, place or time set into the sentence: a space where Chinese meets Latin letters
// or digits, none between Chinese and Chinese.
func (a *App) bkT(key string, args ...string) string {
	parts := strings.Split(a.L.T(key), "%s")
	out := parts[0]
	for i, p := range parts[1:] {
		arg := ""
		if i < len(args) {
			arg = args[i]
		}
		out = a.seam(a.seam(out, arg), p)
	}
	return out
}

func (a *App) seam(l, r string) string {
	if !a.L.Han() || l == "" || r == "" {
		return l + r
	}
	tl, tr := strings.TrimRight(l, " "), strings.TrimLeft(r, " ")
	x, _ := utf8.DecodeLastRuneInString(tl)
	y, _ := utf8.DecodeRuneInString(tr)
	if punct(x) || punct(y) || unicode.Is(unicode.Han, x) && unicode.Is(unicode.Han, y) {
		return tl + tr
	}
	return tl + " " + tr
}

func punct(r rune) bool { return strings.ContainsRune("，。；：？！、「」", r) }

// backupWhen is a moment on its own: 昨晚 3:12 / Last night, 3:12 for the small hours of today.
func (a *App) backupWhen(iso string) string {
	at, now := store.ParseTime(iso).Local(), a.Now()
	if now.Sub(at) < time.Minute {
		return a.L.T("bk.now")
	}
	if smallHours(at, now) {
		return a.bkT("bk.night", i18n.Clock(at))
	}
	return upperFirst(a.when(at))
}

// backupWhenIn is the same moment inside a sentence.
func (a *App) backupWhenIn(iso string) string {
	at := store.ParseTime(iso).Local()
	if smallHours(at, a.Now()) {
		return a.bkT("bk.night.in", i18n.Clock(at))
	}
	return a.when(at)
}

func smallHours(at, now time.Time) bool {
	y, m, d := at.Date()
	Y, M, D := now.Local().Date()
	return y == Y && m == M && d == D && at.Hour() < 6
}

func upperFirst(s string) string {
	r, n := utf8.DecodeRuneInString(s)
	return string(unicode.ToUpper(r)) + s[n:]
}

// daysWithout is whole days without a backup, never under seven: said only once it is long.
func (a *App) daysWithout(iso string) string {
	return itoa(int64(math.Max(7, math.Floor(a.Now().Sub(store.ParseTime(iso)).Hours()/24))))
}

// backupFacts is the row's line: one or two short facts, and whether it is in trouble.
func (a *App) backupFacts(v protocol.BackupView) (facts []string, bad bool) {
	b := v.Backup
	place := ""
	if b.Place != nil {
		place = b.Place.Name
	}
	long := b.Trouble != nil && b.Trouble.Long
	switch b.At {
	case "checking":
		if b.Was != nil {
			return []string{a.L.T("bk.every"), b.Was.Name}, false
		}
		return []string{a.bkT("bk.row.checking", place)}, false
	case "passphrase":
		return []string{a.L.T("bk.row.pass")}, false
	case "first":
		if long {
			return []string{a.bkT("bk.long", a.daysWithout(b.Trouble.Since))}, true
		}
		if b.Trouble != nil {
			return []string{a.L.T("bk.first.wait"), place}, false
		}
		return []string{a.L.T("bk.first"), place}, false
	case "on":
		last := ""
		if b.Last != nil {
			last = b.Last.At
		}
		if long {
			return []string{a.bkT("bk.long", a.daysWithout(last))}, true
		}
		return []string{a.backupWhen(last), place}, false
	}
	return []string{a.L.T("bk.row.off")}, false
}

// backupHome is the computer Ducter runs on, as it stands inside a sentence, and whether it is a Mac.
func (a *App) backupHome() (name string, mac bool) {
	if a.backupHere() {
		return a.L.T("device.local.inline"), true
	}
	home := a.homeDevice()
	return a.homeName(), home != nil && isMacComputer(home)
}

// backupHere: the folders of the computer Ducter runs on are this Mac's own.
func (a *App) backupHere() bool {
	return !a.ClientOnly && (a.Backend != nil || a.onThisMachine() && a.homeElsewhere() == "")
}

// backupPicks: another folder is chosen in the system's own panel. Never for another computer's folders.
func (a *App) backupPicks() bool { return a.PickFolder != nil && a.backupHere() }

type whySaid struct{ title, how string }

// backupWhy is what is in the way and the one thing to do. picking: said while a place is being chosen, not
// after a night's try.
func (a *App) backupWhy(why string, place *protocol.BackupPlace, picking bool) whySaid {
	has := func(k string) bool { return a.L.T(k) != k }
	name, kind := a.L.T("bk.there"), "folder"
	if place != nil {
		name, kind = place.Name, place.Kind
	}
	if !has("bk.why." + why) {
		why = "failed"
	}
	when, sys := "night", "other"
	if picking {
		when = "pick"
	}
	computer, mac := a.backupHome()
	if mac {
		sys = "mac"
	}
	do := "bk.do." + why
	for _, k := range []string{when, kind, sys} {
		if has(do + "." + k) {
			do += "." + k
			break
		}
	}
	about := name
	if why == "not_allowed" || why == "clock" {
		about = computer
	}
	title := a.bkT("bk.why."+why, name)
	if place == nil {
		title = upperFirst(title) // a name is said as it is written
	}
	return whySaid{title, a.bkT(do, about)}
}

// placeField is which field of the form a reason is about; "" when it is about the place as a whole.
func placeFieldOf(why, kind string) string {
	switch kind {
	case "bucket":
		switch why {
		case "unreachable", "bad_place":
			return "address"
		case "no_bucket":
			return "bucket"
		case "key_refused":
			return "key"
		}
	case "folder":
		switch why {
		case "bad_place", "not_there", "not_allowed":
			return "folder"
		}
	}
	return ""
}

// ---------- a place being typed ----------

// storeAddress is an address as it was meant: a bare host is https.
func storeAddress(s string) string {
	s = strings.TrimRight(strings.TrimSpace(s), "/")
	if l := strings.ToLower(s); s == "" || strings.HasPrefix(l, "https://") || strings.HasPrefix(l, "http://") {
		return s
	}
	return "https://" + s
}

// pick is the form as a place, nil while something is missing.
func (f *placeForm) pick(kind string) *protocol.PlacePick {
	if kind == "folder" {
		if s := strings.TrimSpace(f.folder); s != "" {
			return &protocol.PlacePick{Folder: s}
		}
		return nil
	}
	b := protocol.BucketPick{Address: storeAddress(f.address), Bucket: strings.TrimSpace(f.bucket), ID: strings.TrimSpace(f.id), Secret: strings.TrimSpace(f.secret)}
	if b.Secret == "" {
		b.Secret = f.held
	}
	if b.Address == "" || b.Bucket == "" || b.ID == "" || b.Secret == "" {
		return nil
	}
	return &protocol.PlacePick{Bucket: &b}
}

// fill puts in what the door still knows of a try: never the key.
func (f *placeForm) fill(p *protocol.BackupPlace) {
	switch {
	case p == nil:
	case p.Kind == "folder" && f.folder == "":
		f.folder = p.At
	case p.Kind == "bucket" && f.address == "":
		f.address, f.bucket = p.At, p.Name
	}
}

// offerOf is the offer a place was, nil when it isn't there now.
func offerOf(p *protocol.BackupPlace, offers []protocol.PlaceOffer) *protocol.PlaceOffer {
	if p == nil {
		return nil
	}
	for i, o := range offers {
		if o.Kind == p.Kind && o.Name == p.Name && o.Account == p.Account {
			return &offers[i]
		}
	}
	return nil
}

// pickOf is the place of a try as it can be asked for again; nil for a bucket, whose key only the person has.
func pickOf(p *protocol.BackupPlace, offers []protocol.PlaceOffer) *protocol.PlacePick {
	if p == nil || p.Kind == "bucket" {
		return nil
	}
	if o := offerOf(p, offers); o != nil {
		return &protocol.PlacePick{Offer: o.ID}
	}
	if p.Kind == "folder" {
		return &protocol.PlacePick{Folder: p.At}
	}
	return nil
}

// folderName is a folder's own name, on whichever computer it is.
func folderName(p string) string {
	n := path.Base(strings.ReplaceAll(strings.TrimSpace(p), "\\", "/"))
	if n == "." || n == "/" {
		return ""
	}
	return n
}

// ---------- which page it is ----------

// backupScreen is a page: places, folder, bucket, checking, pass or status. change: backups go on meanwhile,
// so there is a way back to them.
type backupScreen struct {
	id     string
	broke  *protocol.BackupBroke
	change bool
}

func brokeKey(b *protocol.BackupBroke) string {
	if b == nil {
		return ""
	}
	s, _ := json.Marshal(b)
	return string(s)
}

// backupScreenOf: a try that ended opens where it can be put right: its form, or the places. With the system's
// folder panel there is no folder form to go back to.
func backupScreenOf(v protocol.BackupView, open, shut string, picks bool) backupScreen {
	at := v.Backup.At
	switch at {
	case "checking":
		return backupScreen{id: "checking"}
	case "passphrase":
		return backupScreen{id: "pass"}
	}
	broke := v.Broke
	if broke != nil && shut == brokeKey(broke) {
		broke = nil
	}
	if at != "off" && open == "" && broke == nil {
		return backupScreen{id: "status"}
	}
	id := open
	if id == "" {
		id = "places"
		if broke != nil && broke.Place != nil && placeFieldOf(broke.Why, broke.Place.Kind) != "" && !(picks && broke.Place.Kind == "folder") {
			id = broke.Place.Kind
		}
	}
	return backupScreen{id: id, broke: broke, change: at != "off"}
}
