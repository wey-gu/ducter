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
}

func init() {
	for k, v := range zhSubjects {
		zh[k] = v
	}
	for k, v := range enSubjects {
		en[k] = v
	}
}
