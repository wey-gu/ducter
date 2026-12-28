// D-PENDING: which of the person's messages say the chat app they were written in: the first of a
// run only. Pure, so the rule is tested without a page (the Mac's: saidin.go).
import type { Bodies } from "@ducter/protocol";

type U = Bodies["user_msg"];
const APPS = ["slack", "telegram", "feishu", "dingtalk", "wecom", "wechat", "imessage"];

/** The chat app these words were written in; "" for Ducter's own apps (the phone's share sheet is
 *  one of them), and where another line already says it (words passed on, words about an app). */
export function saidApp(u: U | undefined): string {
  return u?.via && !u.passed && !u.app && APPS.includes(u.via) ? u.via : "";
}

/** Whether `u` was written where `prev` was. Coming into a thread it hadn't read (D580: the thread
 *  whole, not only what was missed) is another place in the same app. */
export function samePlace(prev: U | undefined, u: U): boolean {
  return !!prev && saidApp(prev) === saidApp(u) && !(u.thread?.said?.length && !u.thread.since);
}

/** How many messages stood before these words in their thread, those the bound left out counted. */
export function threadCount(u: U): number {
  const n = u.thread?.said?.length ?? 0;
  return n ? n + (u.thread?.more ?? 0) : 0;
}

/** The unfolded thread shows its last three first; from which one. */
export const foldAt = (n: number) => (n > 4 ? n - 3 : 0);
