package views

import (
	"testing"
	"time"

	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// D1283: an Auto with nowhere to work: one sentence, the computer that would do on its Go, the others
// beside it; a folder is chosen from the projects known there, never typed into an empty box.
//
//	DUCTER_NEWTASK_SHOTS=<dir> go test ./internal/views -run RoundPlace
func TestRoundPlaceCard(t *testing.T) {
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		w := func(z, e string) string {
			if lang == i18n.ZH {
				return z
			}
			return e
		}
		type on = struct {
			ID    string `json:"id"`
			Name  string `json:"name"`
			Label string `json:"label"`
		}
		air, attic := w("改到 Ada's MacBook Air", "Move to Ada's MacBook Air"), w("改到 attic", "Move to attic")
		sign, pick, hold := w("在 studio 上登录 GitHub", "Sign in to GitHub on studio"), w("选个文件夹", "Choose a folder"), w("让它先停着", "Leave it stopped")
		cards := map[string]protocol.Decision{
			"move": {Question: w("「盯着状态页」停着：studio 上没有 acme/widget 的代码，也拉不下来。Ada's MacBook Air 上有，改到那里做？", "“Status watch” is stopped: studio has no copy of acme/widget and can't download it. Run this Auto on Ada's MacBook Air, which has the code?"),
				GoLabel: air, RoundPlace: &protocol.RoundPlace{Act: "move", At: "studio", On: []on{{"air", "Ada's MacBook Air", air}, {"attic", "attic", attic}}}},
			"signin": {Question: w("「盯着状态页」停着：studio 上没有 acme/widget 的代码，那里也没登录 GitHub，拉不下来。登录一下就接着做？", "“Status watch” is stopped: studio has no copy of acme/widget and can't download it, because it isn't signed in to GitHub. Sign in to GitHub so this Auto can carry on?"),
				GoLabel: sign, RoundPlace: &protocol.RoundPlace{Act: "sign_in", At: "studio", SignIn: sign, Pick: pick}},
			"code": {Question: w("在 studio 上登录 GitHub，登好了「盯着状态页」就接着做。", "Sign in to GitHub on studio, and “Status watch” carries on."),
				GoLabel: w("再要一个码", "Get a new code"), RoundPlace: &protocol.RoundPlace{Act: "sign_in", At: "studio", SignIn: sign},
				DeviceSignIn: &protocol.DeviceSignInAsk{Service: "GitHub", URL: "https://github.com/login/device", Code: "8694-B656", Until: time.Now().Add(14 * time.Minute).UTC().Format(time.RFC3339), CLI: "gh", On: "studio"}},
			"pick": {Question: w("「盯着状态页」停着：studio 上找不到 /srv/widget。让它在哪个文件夹里做？", "“Status watch” is stopped: studio has no /srv/widget. Which folder should it work in?"),
				GoLabel: pick, RoundPlace: &protocol.RoundPlace{Act: "pick", At: "studio", Pick: pick}},
		}
		for name, d := range cards {
			for _, dark := range []bool{false, true} {
				app, sent, tt := newTaskApp(t, lang)
				tt.SetSize(1100, 760)
				tt.SetDark(dark)
				tt.SetScale(2)
				d.DecisionID, d.DefaultOption, d.RoutineID, d.HoldLabel = "dp", "hold", "rt1", hold
				app.Receive(protocol.ServerFrame{T: "events", Events: []protocol.LogEvent{
					protocol.NewEvent(900, time.Now().UTC().Format(time.RFC3339), "default", "channel", protocol.OriginSystem, protocol.KindDecision, d),
				}})
				app.Receive(protocol.ServerFrame{T: "devices", Devices: []protocol.DeviceView{
					{ID: "local", Name: "Ada's MacBook Air", Kind: "laptop", Home: true, State: protocol.DeviceAwake},
					{ID: "studio", Name: "studio", Kind: "mini", State: protocol.DeviceAwake},
				}})
				app.S.OnHand.Routines = []protocol.Routine{{RoutineID: "rt1", Name: w("盯着状态页", "Status watch")}}
				app.Route = RouteConversation
				tt.Frame()
				tt.Frame()
				sz := name + "-" + string(lang)
				if dark {
					sz += "-dark"
				}
				newTaskShot(t, tt, "mac-"+sz)
				if dark && name != "pick" {
					continue
				}
				if !hasText(tt, d.Question) {
					t.Errorf("%s %s: the question isn't on the card: %q", name, lang, tt.Texts())
				}
				if !hasText(tt, hold) {
					t.Errorf("%s %s: no way to leave it stopped", name, lang)
				}
				switch name {
				case "move":
					click(t, tt, attic)
					f, _ := lastFrame[protocol.Decide](sent)
					if f.Option != "go" || f.Place == nil || f.Place.Device != "attic" {
						t.Errorf("the other computer: %+v", f)
					}
				case "pick":
					click(t, tt, pick)
					app.Receive(protocol.ServerFrame{T: "task_new_options", Places: []protocol.PlaceChoice{
						{Name: "widget-site", Place: protocol.Place{Kind: "repo", Device: "local", RepoPath: "/Users/ada/dev/widget-site"}},
						{Name: "hawdb", Place: protocol.Place{Kind: "repo", Device: "local", RepoPath: "/Users/ada/dev/hawdb"}},
						{Name: "elsewhere", Place: protocol.Place{Kind: "repo", Device: "studio", RepoPath: "/srv/elsewhere"}},
						{Name: "billing", Place: protocol.Place{Kind: "repo", Device: "studio", RepoPath: "/srv/billing"}},
						{Place: protocol.Place{Kind: "none"}},
					}})
					tt.Frame()
					newTaskShot(t, tt, "mac-folders-"+string(lang)+map[bool]string{true: "-dark"}[dark])
					// It opens on the computer the card names, with that computer's projects.
					if !app.addf.open || app.addf.device != "studio" || !hasText(tt, "elsewhere") || hasText(tt, "hawdb") {
						t.Fatalf("the sheet lists the projects known on studio: %q %q", app.addf.device, tt.Texts())
					}
					click(t, tt, "Ada's MacBook Air")
					tt.Frame()
					if !hasText(tt, "hawdb") || hasText(tt, "elsewhere") {
						t.Fatalf("another computer's own projects: %q", tt.Texts())
					}
					click(t, tt, app.L.T("addfolder.other"))
					tt.Frame()
					if app.addf.known {
						t.Error("another folder leads to the sheet's own ways")
					}
					app.afPlaced(protocol.PlaceChoice{Name: "hawdb", Place: protocol.Place{Kind: "repo", Device: "local", RepoPath: "/Users/ada/dev/hawdb"}})
					f, _ := lastFrame[protocol.Decide](sent)
					if f.Place == nil || f.Place.Path != "/Users/ada/dev/hawdb" || f.Place.Device != "local" {
						t.Errorf("the chosen folder answers the card: %+v", f)
					}
				}
			}
		}
	}
}
