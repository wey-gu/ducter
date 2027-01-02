package views

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"github.com/wey-gu/ducter/apps/desktop/internal/i18n"
	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// D1284 on the Mac: coming back after five hours (the made-up afternoon of apps/web/demo-away.ts).
// stage: away (one question), asks (three), calm (none), many, quiet (nothing to report), here (they never left).
func cbApp(t *testing.T, lang i18n.Lang, stage string) *App {
	t.Helper()
	app, _ := iaApp(t, lang)
	app.LocaleFixed = true
	say := func(z, e string) string {
		if lang == i18n.ZH {
			return z
		}
		return e
	}
	now := time.Now().UTC()
	seq := int64(0)
	var evs []protocol.LogEvent
	put := func(ago time.Duration, origin protocol.Origin, kind string, body any) int64 {
		seq++
		evs = append(evs, protocol.NewEvent(seq, now.Add(-ago).Format(time.RFC3339), "default", "channel", origin, kind, body))
		return seq
	}
	var tasks []protocol.TaskCard
	open := func(id, title string, att protocol.Attention) {
		c := protocol.TaskCard{TaskID: id, Title: title, Attention: att, Residency: protocol.Parked}
		if att == protocol.NeedsYou {
			c.PendingDecisionID = "d_" + id
		}
		tasks = append(tasks, c)
	}
	const h = time.Hour
	u := put(6*h, protocol.OriginUser, protocol.KindUserMsg, protocol.UserMsg{Text: say("把旧手机里的照片搬到 NAS；结账页在 iPad 上错位，修好上线；顺便看看春节回成都的机票。1.8 版今天能发吗？", "Move the photos off the old phone to the NAS. The checkout page is broken on iPad: fix it and ship it. And look at flights to Chengdu for the holidays. Can 1.8 go out today?")})
	put(6*h, protocol.OriginPartner, protocol.KindAIMsg, protocol.AIMsg{Text: say("能，安装包正在打，下午就发。", "Yes. The installers are building; it goes out this afternoon."), ReplyTo: u})
	put(6*h, protocol.OriginUser, protocol.KindReadReceipt, protocol.ReadReceipt{UpToSeq: seq})
	small := [][3]string{
		{"w0", "搜索结果少一页", "Search drops a page"}, {"w7", "重复扣款的那张单子", "The order charged twice"}, {"w8", "升级测试用的浏览器", "Newer browser for the tests"},
		{"w1", "登录过期没有提示", "No word when sign-in expires"}, {"w2", "深色模式里看不清的链接", "Links too faint in dark mode"}, {"w3", "导出 CSV 乱码", "Garbled CSV export"},
		{"w4", "订单页打开太慢", "Orders page opens slowly"}, {"w5", "邮件里的旧地址", "Old address in emails"}, {"w9", "地图缩放卡住", "Map zoom gets stuck"},
		{"w10", "通知发了两次", "Notifications sent twice"}, {"w11", "清掉没人用的开关", "Remove unused switches"}, {"w12", "图片压缩太狠", "Pictures compressed too hard"},
	}
	title := map[string]string{}
	for _, s := range small {
		title[s[0]] = say(s[1], s[2])
		open(s[0], title[s[0]], protocol.Working)
	}
	title["photos"], title["flights"], title["release"], title["ipad"] = say("旧手机的照片搬到 NAS", "Photos off the old phone"), say("春节回成都的机票", "Flights to Chengdu"), say("发布 1.8 版", "Release 1.8"), say("结账页在 iPad 上错位", "Checkout page on iPad")
	line := func(ago time.Duration, id, z, e string, l protocol.AwayLine) int64 {
		words := say(z, e)
		l.Subject, l.TaskID, l.Title, l.Line = "task:"+id, id, title[id], words
		if first, _, more := strings.Cut(words, "\n\n"); more {
			l.Line, l.Text = first, words
		}
		if l.Why != "" || l.End != "" {
			l.Own, l.Text = put(ago, protocol.OriginPartner, protocol.KindAIMsg, protocol.AIMsg{Text: words}), words
		}
		return put(ago, protocol.OriginSystem, protocol.KindAwayLine, l)
	}
	var asks []protocol.LivingItem // one living message, written again while it is unread
	var living int64
	ask := func(id, z, e, goz, goe string) {
		q := say(z, e)
		open(id, title[id], protocol.NeedsYou)
		put(10*time.Minute, protocol.OriginSystem, protocol.KindDecision, protocol.Decision{DecisionID: "d_" + id, TaskID: id, Question: q, GoLabel: say(goz, goe), DefaultOption: "hold"})
		asks = append(asks, protocol.LivingItem{TaskID: id, Kind: "decision", Text: q, DecisionID: "d_" + id})
		before := living
		living = put(10*time.Minute, protocol.OriginPartner, protocol.KindLivingMsg, protocol.LivingMsg{Items: asks})
		evs[len(evs)-1].Supersedes = before
	}
	open("release", title["release"], protocol.Blocked)
	switch stage {
	case "quiet":
	case "here":
		line(0, "release", "还剩 2 项检查，过了就自动发。", "Two checks left; it goes out by itself after them.", protocol.AwayLine{})
		put(0, protocol.OriginUser, protocol.KindReadReceipt, protocol.ReadReceipt{UpToSeq: seq})
	default:
		w0 := line(5*h, "w0", "复审过了，还有 4 项检查在排队。", "It passed review; 4 checks are still queued.", protocol.AwayLine{})
		line(4*h, "w8", "新版浏览器装好了，在重跑界面测试。", "The newer browser is in; the screen tests are running again.", protocol.AwayLine{})
		line(4*h, "w7", "找到重复扣款的原因了：点两次付款会下两张单。", "I found why it charged twice: two taps on Pay make two orders.", protocol.AwayLine{})
		line(3*h, "w7", "修好了，正在等检查。", "Fixed; waiting for the checks.", protocol.AwayLine{})
		line(3*h, "w0", "检查全过了，正在合并。", "All checks passed; it is merging.", protocol.AwayLine{Over: []int64{w0}})
		if stage == "many" {
			for _, id := range []string{"w1", "w2", "w3", "w4", "w5", "w9", "w10"} {
				line(2*h, id, "改好了，在等检查跑完。", "The change is in; its checks are running.", protocol.AwayLine{})
			}
		}
		open("photos", title["photos"], protocol.Done)
		open("flights", title["flights"], protocol.Done)
		line(2*h, "photos", "旧手机的 3,412 张照片都在 NAS 上了，按年份分好了。旧手机上的还没删，等你看过再说。", "All 3,412 photos are on the NAS, sorted by year. The ones on the old phone are still there until you've looked.", protocol.AwayLine{Why: "result", End: "done"})
		line(h, "flights", "回成都最合适的是 2 月 3 日早上那班，1,180 元，直飞。\n\n- 2 月 3 日 08:20，直飞，1,180 元\n- 2 月 4 日 13:05，直飞，1,420 元", "The best flight to Chengdu is the morning one on 3 February: ¥1,180, direct.\n\n- 3 Feb 08:20, direct, ¥1,180\n- 4 Feb 13:05, direct, ¥1,420", protocol.AwayLine{Why: "result", End: "done"})
		line(h, "release", "1.8 今天发不了，改到明天上午：打包的机器坏了，正在换。", "1.8 won't go out today. It moves to tomorrow morning: the build machine broke and is being replaced.", protocol.AwayLine{Why: "change", Was: say("今天下午发", "it goes out this afternoon")})
		if stage == "asks" {
			title["w13"], title["w6"] = say("每周备份的检查", "Weekly backup check"), say("阿拉伯语的排版", "Arabic layout")
			ask("w13", "备份盘只剩 6 GB。要删掉去年的备份吗？", "The backup disk has 6 GB left. Delete last year's backups?", "删掉", "Delete them")
			ask("w6", "阿拉伯语的版面，要请人看一遍再上线吗？", "Should someone who reads Arabic look at the layout before it ships?", "先请人看", "Have it checked")
		}
		if stage != "calm" {
			ask("ipad", "支付组件的旧版 3 月停用。要现在把结账页升到新版吗？", "The old payment component stops working in March. Move the checkout page to the new one now?", "好，升级", "Move it")
		}
	}
	app.Receive(protocol.ServerFrame{T: "welcome", Can: []string{"terminal", "line_quotes", "tasks_per_computer"}, Persona: "default", PersonaName: say("小鸭", "Duckie"), HeadSeq: seq})
	app.Receive(protocol.ServerFrame{T: "events", Events: evs})
	app.Receive(protocol.ServerFrame{T: "on_hand", OnHand: &protocol.OnHand{Tasks: tasks}})
	return app
}

func cbDraw(app *App, w int, dark ...bool) *ui.Tester {
	tt := ui.NewTesterWith(app.View, w, 900, ui.TesterOptions{Preferences: ui.Preferences{ReduceMotion: true}})
	tt.SetScale(2)
	tt.SetDark(len(dark) > 0 && dark[0])
	for range 4 {
		tt.Frame()
	}
	return tt
}

func TestComingBack(t *testing.T) {
	count := func(tt *ui.Tester, s string) (n int) {
		for _, x := range tt.Texts() {
			if strings.Contains(x, s) {
				n++
			}
		}
		return n
	}
	app := cbApp(t, i18n.EN, "away")
	tt := cbDraw(app, 1150)
	for _, w := range []string{app.L.T("living.away"), "Changed", "Told you before: it goes out this afternoon", "Flights to Chengdu", "All checks passed; it is merging.", "I found why it charged twice", "9 more at work"} {
		if count(tt, w) == 0 {
			t.Errorf("%q is missing: %q", w, tt.Texts())
		}
	}
	// Said once: the messages the rows stand for are not drawn beside them, nor what a newer line replaced.
	said := 0
	for _, x := range tt.Texts() {
		if strings.HasPrefix(x, "All 3,412 photos") {
			said++
		}
	}
	if said != 1 {
		t.Errorf("the result is said %d times", said)
	}
	if count(tt, "It passed review") != 0 || count(tt, app.L.T("conv.divider")) != 0 {
		t.Errorf("a replaced line or a second divider shows: %q", tt.Texts())
	}
	many := cbDraw(cbApp(t, i18n.EN, "many"), 1150)
	if count(many, "8 more with news") == 0 || count(many, "Search drops a page") != 0 {
		t.Errorf("more than fits is not one line: %q", many.Texts())
	}
	here := cbApp(t, i18n.EN, "here")
	tt = cbDraw(here, 1150)
	if count(tt, here.L.T("living.away")) != 0 || count(tt, "Two checks left") == 0 {
		t.Errorf("present, it is one quiet line: %q", tt.Texts())
	}
	quiet := cbDraw(cbApp(t, i18n.EN, "quiet"), 1150)
	if count(quiet, app.L.T("living.away")) != 0 {
		t.Errorf("nothing to report draws nothing: %q", quiet.Texts())
	}
}

// DUCTER_SHOTS_DIR=$PWD/.shots/coming-back go test ./internal/views -run TestComingBackShots
func TestComingBackShots(t *testing.T) {
	dir := os.Getenv("DUCTER_SHOTS_DIR")
	if dir == "" {
		t.Skip("DUCTER_SHOTS_DIR not set")
	}
	for _, x := range []struct {
		stage string
		lang  i18n.Lang
		w     int
		dark  bool
		open  bool
	}{
		{"away", i18n.ZH, 1000, false, false}, {"away", i18n.EN, 1150, true, false}, {"away", i18n.EN, 1400, false, true},
		{"asks", i18n.EN, 1000, false, false}, {"asks", i18n.ZH, 1400, true, false}, {"calm", i18n.ZH, 1150, false, false},
		{"many", i18n.EN, 1150, false, false}, {"here", i18n.ZH, 1150, false, false}, {"here", i18n.EN, 1000, true, false}, {"quiet", i18n.ZH, 1150, true, false},
	} {
		app := cbApp(t, x.lang, x.stage)
		paper := "light"
		if x.dark {
			paper = "dark"
		}
		if x.open {
			app.cameBack.row = map[int64]bool{}
			for _, e := range app.S.Channel {
				if e.Away != nil {
					for _, r := range protocol.AwayRows(e.Away.Lines) {
						if r.TaskID == "flights" || r.TaskID == "w0" {
							app.cameBack.row[r.Stand[len(r.Stand)-1].Seq] = true
						}
					}
				}
			}
		}
		tt := cbDraw(app, x.w, x.dark)
		tt.Advance(time.Second) // the page's ground has faded to its theme
		tt.Frame()
		writeSubjectShot(t, filepath.Join(dir, fmt.Sprintf("mac-%s-%s-%d-%s.png", x.stage, langName(x.lang), x.w, paper)), tt.Image())
	}
}
