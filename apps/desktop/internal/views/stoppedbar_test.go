package views

import (
	"testing"
	"time"

	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// D1171: a task that counts as needing you says why over its composer, with its ways on; opened, it
// used to show nothing to press (the author, 2026-12-26).
func TestStoppedTaskHasItsWaysOn(t *testing.T) {
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		for _, w := range []int{1000, 1400} {
			app, _, tt := newTaskApp(t, lang)
			at := time.Now().Add(-40 * time.Minute).UTC().Format(time.RFC3339)
			why := "合入前的复核都通过了，但这个任务没有合并权限，请维护者在 GitHub 上转正式并合并。"
			if lang == i18n.EN {
				why = "Every check before the merge passed, but this task may not merge: a maintainer has to mark it ready and merge it on GitHub."
			}
			card := protocol.TaskCard{TaskID: "t_stop", Persona: "default", Title: "Flow #56", Harness: "codex", Attention: protocol.Blocked, Residency: "parked",
				OpenedAt: at, UpdatedAt: at, LastReport: &protocol.Report{TaskID: "t_stop", State: "blocked", Summary: why},
				Truth: &protocol.TaskTruth{State: protocol.TruthNeedsYou, Needs: "stopped", WaitsFor: why, Since: at}}
			app.Receive(protocol.ServerFrame{T: "on_hand", OnHand: &protocol.OnHand{Tasks: []protocol.TaskCard{card}}})
			app.OpenTask("t_stop")
			tt.SetDark(w == 1400)
			tt.SetSize(w, 800)
			tt.Frame()
			tt.Advance(time.Second)
			tt.Frame()
			saidShot(t, tt, "stopped-"+string(lang)+map[int]string{1000: "-1000", 1400: "-1400"}[w])
			for _, k := range []string{"onhand.quiet.go", "onhand.quiet.drop"} {
				if !hasText(tt, app.L.T(k)) {
					t.Errorf("%s at %d: no %q over the composer: %q", lang, w, app.L.T(k), tt.Texts())
				}
			}
		}
	}
}
