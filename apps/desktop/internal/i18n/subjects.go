package i18n

// D653 (research/244 rules 1 and 8): one living card per subject. The
// same keys and words as the web client (apps/web/src/i18n-subjects.ts);
// apps/web/test/words.test.ts keeps them equal.

var zhSubjects = Table{
	"subject.working": "在做",
	"subject.waiting": "等你",
	"subject.left":    "你让它先停着",
	"subject.done":    "做完了",
	"subject.failed":  "没做成",
	// D1167: under an answer that went to a task, while it is the last thing said; a press opens the task.
	"said.on_it":    "在按你说的做",
	"always.after":  "以后这类不再问你",
	"subject.label": "工作的进展",
	// D1284: coming back.
	"back.changed": "有变化",
	"back.was":     "之前说的是：%s",
	"back.more":    "还有 %d 个有新消息",
	"back.working": "其他 %d 个在做",
	"back.waiting": "其他 %d 个等结果",
	"back.both":    "其他的，%d 个在做，%d 个等结果",
	"back.open":    "打开看看",
}

var enSubjects = Table{
	"subject.working": "Working",
	"subject.waiting": "Needs you",
	"subject.left":    "You left it stopped",
	"subject.done":    "Done",
	"subject.failed":  "Didn't work",
	"said.on_it":      "On it",
	"always.after":    "This kind goes without asking now",
	"subject.label":   "How this work is going",
	"back.changed":    "Changed",
	"back.was":        "Told you before: %s",
	"back.more":       "%d more with news",
	"back.working":    "%d more at work",
	"back.waiting":    "%d more waiting",
	"back.both":       "Besides these, %d at work and %d waiting",
	"back.open":       "Open",
}

func init() {
	for k, v := range zhSubjects {
		zh[k] = v
	}
	for k, v := range enSubjects {
		en[k] = v
	}
}
