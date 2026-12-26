// D653 (research/244 rules 1 and 8): one living card per subject, under the message that
// started the work. The same keys and words as the Mac (apps/desktop/internal/i18n/subjects.go);
// test/subjects.test.ts keeps them equal. A state is one word, never a joined line.
export const subjectWords: { zh: Record<string, string>; en: Record<string, string> } = {
  zh: {
    "subject.working": "在做",
    // D1167: under an answer that went to a task, while it is the last thing said; a press opens the task.
    "said.on_it": "在按你说的做",
    "always.after": "以后这类不再问你",
    "subject.waiting": "等你",
    "subject.left": "你让它先停着",
    "subject.done": "做完了",
    "subject.failed": "没做成",
    "subject.label": "工作的进展",
  },
  en: {
    "subject.working": "Working",
    "said.on_it": "On it",
    "always.after": "This kind goes without asking now",
    "subject.waiting": "Needs you",
    "subject.left": "You left it stopped",
    "subject.done": "Done",
    "subject.failed": "Didn't work",
    "subject.label": "How this work is going",
  },
};
