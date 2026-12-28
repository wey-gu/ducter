// D1222 (design/goal-go.md): the one read before a question reaches the person, as the Log keeps it.

/** What came of it: ask (the card), go (a step inside work they handed over), answer (they said it already),
 *  own (the asker's own choice of method), waiting (the same matter is open already), elsewhere (nobody asked
 *  could carry a yes out, so the asker finds who can or says what can't be done). */
export type AskWould = "ask" | "go" | "answer" | "own" | "waiting" | "elsewhere";

export type AskWhy = "handed" | "settled" | "method" | "open" | "nobody" | "never" | "theirs" | "held" | "outside" | "finding" | "no_words" | "unproven" | "no_answer" | "ask_first" | "off" | "write_access" | "not_reviewed" | "burst" | "again";
