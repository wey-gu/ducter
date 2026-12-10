package views

import (
	"os"
	"strings"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// D958: 它替你留意 / Looks out for. Settings › 伙伴 with 多比's 改一下 open,
// the two kinds the person gave it as the shared chips, at 1000 and 1400,
// light and dark, against the demo core:
//
//	DUCTER_PORT=7862 DUCTER_DATA_DIR=<scratch> DEMO_LANG=zh bun apps/web/demo-looks-out.ts
//	DUCTER_LOOKS_URL=ws://127.0.0.1:7862/ws DUCTER_SHELL_LANG=zh DUCTER_SHOTS_DIR=<repo>/.shots/looks-out \
//	  go test ./internal/views -run LooksOutShots
func TestLooksOutShots(t *testing.T) {
	url := os.Getenv("DUCTER_LOOKS_URL")
	if url == "" {
		t.Skip("DUCTER_LOOKS_URL not set")
	}
	lang := i18n.ZH
	if os.Getenv("DUCTER_SHELL_LANG") == "en" {
		lang = i18n.EN
	}
	h := newLive(t, url, lang)
	h.app.LocaleFixed, h.app.L = true, i18n.New(lang)
	h.tt.SetTitleBar(ui.TitleBar{Height: ChromeH, Left: 78})
	settle := func() {
		for i := 0; i < 8; i++ {
			h.until("frames", func() bool { return true })
			h.tt.Advance(200 * time.Millisecond)
		}
	}
	h.until("partners", func() bool { return len(h.app.S.Partners) == 3 })
	h.app.openTab(TabPartner)
	var dobby protocol.PartnerInfo
	for _, p := range h.app.S.Partners {
		if len(p.LooksOut) > 0 {
			dobby = p
		}
	}
	if dobby.ID == "" {
		t.Fatal("no partner that looks out for anything")
	}
	for _, w := range []int{1000, 1400} {
		h.tt.SetSize(w, 2300)
		h.app.partners.editing, h.app.partners.editName, h.app.partners.editAbout = dobby.ID, dobby.Name, dobby.About
		d302Both(t, h.app, h.tt, settle, "looks-out-"+itoa(int64(w)), lang)
		h.app.partners.editing = ""
	}
}

// 它替你留意 is the shared chip with its ×, only for another partner with something given, under 任务交给.
func TestLooksOutSource(t *testing.T) {
	src, err := os.ReadFile("partners_thinks.go")
	if err != nil {
		t.Fatal(err)
	}
	s := string(src)
	body := s[strings.Index(s, "func (a *App) looksOut"):]
	body = body[:strings.Index(body, "\n}\n")]
	for _, want := range []string{"p.ID == protocol.DefaultPartner || len(p.LooksOut) == 0", "a.chipButtonClose(", "LooksOut: &rest", "said.partner.looksOut.back"} {
		if !strings.Contains(body, want) {
			t.Errorf("looksOut lacks %q", want)
		}
	}
	p, _ := os.ReadFile("partners.go")
	if !strings.Contains(string(p), "a.tasksPick(c, p)\n\t\t\t\t\t\t\ta.looksOut(c, p)") {
		t.Error("它替你留意 sits right under 任务交给 in 改一下")
	}
}
