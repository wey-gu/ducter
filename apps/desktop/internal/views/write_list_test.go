package views

import (
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/client"
	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

var batchBooks = map[i18n.Lang][][3]string{
	i18n.ZH: {{"百年孤独", "加西亚·马尔克斯", "朋友推荐，先读前三章看看节奏。"}, {"活着", "余华", ""}, {"边城", "沈从文", ""}, {"看不见的城市", "伊塔洛·卡尔维诺", ""}, {"三体", "刘慈欣", "重读第二部，把里面提到的几个假设记下来，周末和读书会的人聊。"}, {"围城", "钱锺书", ""}, {"呐喊", "鲁迅", ""}, {"小王子", "圣埃克苏佩里", ""}, {"城南旧事", "林海音", ""}, {"人类群星闪耀时：十四篇历史特写，附译后记与年表", "斯特凡·茨威格", ""}, {"平凡的世界", "路遥", ""}, {"我与地坛", "史铁生", ""}},
	i18n.EN: {{"Piranesi", "Susanna Clarke", "Recommended by a friend. Try the first three chapters."}, {"Stoner", "John Williams", ""}, {"Middlemarch", "George Eliot", ""}, {"Invisible Cities", "Italo Calvino", ""}, {"The Left Hand of Darkness", "Ursula K. Le Guin", "For the book club. Bring two questions to the meeting on Saturday."}, {"Gilead", "Marilynne Robinson", ""}, {"Dune", "Frank Herbert", ""}, {"Emma", "Jane Austen", ""}, {"Austerlitz", "W. G. Sebald", ""}, {"The Library Book: A Story of Books, Fire and the People Who Look After Them", "Susan Orlean", ""}, {"Beloved", "Toni Morrison", ""}, {"Kindred", "Octavia E. Butler", ""}},
}

// A long name as the question cuts it (write-list.ts's quotable), and whole.
var batchLong = map[i18n.Lang][2]string{
	i18n.ZH: {"读书清单'2027 上半年'：朋友推荐的、读书会要读的、自己想读…", "读书清单「2027 上半年」：朋友推荐的、读书会要读的、自己想读的，还有没决定要不要读的，都先放在这里，月底再一起整理"},
	i18n.EN: {"Reading list 'first half of 2027': from friends, for the…", "Reading list “first half of 2027”: from friends, for the book club, for myself, and the ones I can't decide on yet"},
}

func batchCard(lang i18n.Lang, n int) protocol.Decision {
	w := func(zh, en string) string { return pastWord(lang, zh, en) }
	l := &protocol.WriteList{N: n, Where: w("读书清单", "Reading list"), Note: w("OOMOL 没说谁能看到，也没说能不能撤回。", "OOMOL doesn't say who can see it or whether it can be undone.")}
	full := ""
	for i := range n {
		b := batchBooks[lang][i%12]
		title := b[0]
		if i >= 12 {
			title += w("（下）", ", part two")
		}
		l.Items = append(l.Items, protocol.WriteListItem{Title: title, Goes: &protocol.GoesOut{Facts: []protocol.GoesFact{{Label: w("作者", "Author"), Value: b[1]}, {Label: w("状态", "Status"), Value: w("想读", "To read")}}, Text: b[2]}})
		full += fmt.Sprintf("%d. %s\n", i+1, title)
	}
	ask := w(fmt.Sprintf("往「读书清单」里加这 %d 条？", n), fmt.Sprintf("Add these %d entries to “Reading list”?", n))
	return protocol.Decision{DecisionID: "d1", Question: full + "\n" + ask, GoLabel: w(fmt.Sprintf("加这 %d 条", n), fmt.Sprintf("Add all %d", n)), DefaultOption: "hold", Write: &protocol.WriteAsk{Connection: "OOMOL", Action: "notion.create_page", Ask: ask, List: l}}
}

func batchCame(n int, at map[int]string, upTo int) []protocol.ItemCame {
	var out []protocol.ItemCame
	for i := range upTo {
		x := protocol.ItemCame{S: "done"}
		if s := at[i]; s != "" {
			x.S = s
		}
		if x.S == "failed" {
			x.Why = "validation_error: 400"
		}
		out = append(out, x)
	}
	return out
}

// D1311 (#1054): one card for a whole batch of writes: how many, where and every title, each opening to all
// it holds; how it goes while it is written; and afterwards the numbers as they are.
//
//	DUCTER_BATCH_SHOTS=$PWD/../../.shots/write-batch go test ./internal/views -run TestWriteBatchCard
func TestWriteBatchCard(t *testing.T) {
	dir := os.Getenv("DUCTER_BATCH_SHOTS")
	noRelayWait(t)
	for _, lang := range []i18n.Lang{i18n.ZH, i18n.EN} {
		L := i18n.New(lang)
		for _, k := range []struct {
			name string
			n    int
			run  *protocol.WriteListRun
			open int // this row is pressed first
			want []string
			not  []string
		}{
			{name: "open2", n: 2, want: []string{L.T("wl.n", 2)}},
			{name: "open12", n: 12, want: []string{L.T("wl.n", 12)}, not: []string{L.T("always.do"), L.T("ask.rest.open")}},
			{name: "cut", n: 2, want: []string{batchLong[lang][0], batchLong[lang][1]}},
			{name: "open20", n: 20, want: []string{L.T("wl.n", 20)}},
			{name: "item", n: 12, open: 5, want: []string{batchBooks[lang][4][1], L.T("wl.n", 12)}},
			{name: "writing", n: 12, run: &protocol.WriteListRun{Came: batchCame(12, nil, 5)}, want: []string{L.T("wl.going", 5, 12)}, not: []string{L.T("wl.all", 12)}},
			{name: "all", n: 12, run: &protocol.WriteListRun{Came: batchCame(12, nil, 12), Ended: true}, want: []string{L.T("wl.all", 12), map[i18n.Lang]string{i18n.ZH: "加这 12 条", i18n.EN: "Add all 12"}[lang]}, not: []string{batchBooks[lang][0][0]}},
			{name: "some", n: 12, run: &protocol.WriteListRun{Came: batchCame(12, map[int]string{3: "failed"}, 12), Ended: true}, want: []string{L.T("wl.went", 11), L.T("wl.refused", 1), L.T("wl.s.failed")}, not: []string{L.T("wl.all", 12)}},
			{name: "unclear", n: 12, run: &protocol.WriteListRun{Came: batchCame(12, map[int]string{1: "failed", 2: "lost", 3: "left", 4: "left", 5: "left", 6: "left", 7: "left", 8: "left", 9: "left", 10: "left", 11: "left"}, 12), Ended: true, Stopped: "errors"}, want: []string{L.T("wl.went", 1), L.T("wl.unsure", 1), L.T("wl.left", 9), autospace(L.T("wl.stop.errors"))}, not: []string{L.T("wl.all", 12)}},
		} {
			for _, width := range []int{1000, 1400} {
				app, _ := iaApp(t, lang)
				app.Status = client.Connected
				now := time.Now().UTC().Format(time.RFC3339Nano)
				d := batchCard(lang, k.n)
				if k.name == "cut" { // a place whose name is too long for the question
					d.Write.Ask = strings.ReplaceAll(d.Write.Ask, d.Write.List.Where, batchLong[lang][0])
					d.Question, d.Write.List.Where = "1. …\n\n"+d.Write.Ask, batchLong[lang][0]
					d.Write.List.Facts = []protocol.GoesFact{{Label: pastWord(lang, "地方", "Place"), Value: batchLong[lang][1]}}
				}
				evs := []protocol.LogEvent{
					protocol.NewEvent(1, now, "default", "channel", protocol.OriginUser, protocol.KindUserMsg, protocol.UserMsg{Text: pastWord(lang, "把这些书都加到我的读书清单里", "Add these books to my reading list")}),
					protocol.NewEvent(2, now, "default", "channel", protocol.OriginPartner, protocol.KindDecision, d),
				}
				if k.run != nil {
					k.run.DecisionID, k.run.N = "d1", k.n
					evs = append(evs, protocol.NewEvent(3, now, "default", "channel", protocol.OriginUser, protocol.KindDecisionResolved, protocol.DecisionResolved{DecisionID: "d1", Option: "go", By: "user"}),
						protocol.NewEvent(4, now, "default", "channel", "system", protocol.KindWriteList, *k.run))
				}
				app.Receive(protocol.ServerFrame{T: "events", Events: evs})
				if got := app.S.Decisions["d1"]; got.Question != d.Write.Ask || !strings.HasPrefix(got.Write.Full, "1. ") {
					t.Fatalf("the card asks %q, a chat app gets %q", got.Question, got.Write.Full)
				}
				tt := ui.NewTesterWith(app.View, width, 820, ui.TesterOptions{Preferences: ui.Preferences{ReduceMotion: true}})
				tt.SetTitleBar(ui.TitleBar{Height: ChromeH, Left: 78})
				frames := func() {
					for range 5 {
						tt.Frame()
						tt.Advance(200 * time.Millisecond)
					}
				}
				frames()
				if k.open > 0 {
					key := "wl:d1:" + itoa(int64(k.open-1))
					click(t, tt, batchBooks[lang][k.open-1][0])
					frames()
					if !app.open[key] || app.wlScroll["d1"].Y <= 0 {
						t.Fatalf("%s: pressed, it opens (%v) and is brought into its box (%v)", lang, app.open[key], app.wlScroll["d1"].Y)
					}
				}
				all := strings.Join(tt.Texts(), " | ")
				for _, want := range append(k.want, autospace(d.Write.Ask)) {
					if !strings.Contains(all, want) {
						t.Errorf("%s %s %d: no %q in %q", lang, k.name, width, want, all)
					}
				}
				for _, not := range k.not {
					if strings.Contains(all, not) {
						t.Errorf("%s %s %d: %q has no place here: %q", lang, k.name, width, not, all)
					}
				}
				// Every title is on the card, whole (the rows out of sight are a scroll away in their own box).
				if k.name != "all" {
					for _, it := range d.Write.List.Items {
						if !strings.Contains(all, autospace(it.Title)) {
							t.Errorf("%s %s %d: %q isn't on the card: %q", lang, k.name, width, it.Title, all)
						}
					}
				}
				if dir != "" {
					_ = os.MkdirAll(dir, 0o755)
					for _, mode := range []string{"light", "dark"} {
						app.Local.SetAppearance(mode)
						tt.SetScale(2)
						frames()
						d596Write(t, dir, fmt.Sprintf("mac-%s-%d-%s-%s", k.name, width, lang, mode), tt.Image())
						tt.SetScale(1)
					}
					app.Local.SetAppearance("system")
				}
			}
		}
	}
}
