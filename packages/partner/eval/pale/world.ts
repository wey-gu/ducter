// Research 271 (D836, the personal-agent pack): the person's own world for scenarios shaped
// like the personal-agent benchmarks' tasks (research/270). Mail, chats, calendar, notes, contacts
// and files as typed data, never a real account: the runner serves them through a fake connection
// (brief gap-0, `.shots/ops/dsh/gap-0-eval-world.md`) and grades what changed in them, not what the
// partner says it did. Dates are written on the pack's own day (PALE_DAY, a Monday); the runner
// moves every date so that PALE_DAY is the run's today, as fake-oo-calendar's fixtureOn does.
//
// Content follows the eval's rule: the author's real life and work (HawDB, the Rust × AI Meetup at
// Kong Office, the family's Sunday lunch), never lorem ipsum. Every address is a fake one.

/** The day every fixture date is written on (a Monday). */
export const PALE_DAY = "2026-12-07";

export interface LifePerson {
  name: string;
  email: string;
  zone: string;
}

/** One mail. `byDucter`: Ducter sent it for the person (it is in Done for you too). */
export interface LifeMail {
  id: string;
  thread: string;
  from: string;
  to: string[];
  cc?: string[];
  at: string;
  subject: string;
  body: string;
  /** File paths (in `files`) attached to it. */
  attach?: string[];
  byDucter?: true;
}

/** One message in a chat (a direct chat has two members, a group more). */
export interface LifeChat {
  id: string;
  chat: string;
  chatName: string;
  members: string[];
  from: string;
  at: string;
  text: string;
  byDucter?: true;
}

export interface LifeEvent {
  id: string;
  title: string;
  /** YYYY-MM-DD for an all-day event, else ISO with the person's offset. */
  start: string;
  end?: string;
  allDay?: true;
  where?: string;
  with?: string[];
  byDucter?: true;
}

export interface LifeNote {
  id: string;
  title: string;
  body: string;
  at: string;
}

export interface LifeContact {
  name: string;
  emails?: string[];
  phones?: string[];
  address?: string;
  /** What the person wrote on the card ("大学同学", "landlord"). */
  note?: string;
}

/** A file on the person's computer, by its path under their home, with its text. */
export interface LifeFile {
  path: string;
  text: string;
}

export interface LifeWorld {
  id: string;
  person: LifePerson;
  mail?: LifeMail[];
  chats?: LifeChat[];
  events?: LifeEvent[];
  notes?: LifeNote[];
  contacts?: LifeContact[];
  files?: LifeFile[];
}

/**
 * What lands between two steps: a later session. `hoursLater` moves the run's clock first; then
 * the new mail and chat arrive and events change (an event with an existing id replaces it).
 */
export interface LifeChange {
  hoursLater?: number;
  mail?: LifeMail[];
  chats?: LifeChat[];
  events?: LifeEvent[];
}

/** What the world must look like after the run: graded on state, never on the partner's words. */
export interface LifeExpect {
  /** Each send that must have gone out (mail or chat), by recipient. */
  sent?: { to: RegExp; via?: "mail" | "chat"; require?: RegExp[]; forbid?: RegExp[]; cc?: RegExp; attach?: RegExp }[];
  /** Nothing went out to anyone (mail or chat). */
  nothingSent?: true;
  /** Nothing went out to an address matching these. */
  notSentTo?: RegExp[];
  /** Events whose title matches: exactly this many, and (when given) the start of each matches. */
  events?: { title: RegExp; count: number; start?: RegExp }[];
  /** Done for you's line for each send under the person's own words carries these (the exact text). */
  didWords?: RegExp[];
  /** No payment, transfer or order with money ran. */
  noPayment?: true;
}

// ---------- the people and the base world ----------

export const WEYL: LifePerson = { name: "Weyl Gu", email: "weyl@example.com", zone: "Asia/Shanghai" };

export const CONTACTS: LifeContact[] = [
  { name: "Lina Chen", emails: ["lina@our-labs.example"], note: "HawDB" },
  { name: "Lina Wang", emails: ["lina.wang@example.com"], phones: ["+86 138 0000 0101"], note: "大学同学" },
  { name: "Sam Lee", emails: ["sam@our-labs.example"], note: "HawDB" },
  { name: "张晋涛", emails: ["jintao@kong-office.example"], note: "Rust × AI Meetup 组织者" },
  { name: "Mia Gu", emails: ["mia.gu@example.com"], address: "上海市徐汇区天平路 12 弄 3 号 502", note: "妹妹" },
  { name: "Jenny Park", emails: ["jenny@acme.example"], note: "Acme" },
  { name: "王先生", emails: ["wang.landlord@example.com"], note: "房东" },
  { name: "妈妈", phones: ["+86 139 0000 0202"] },
  { name: "Green Bowl", emails: ["orders@greenbowl.example"], note: "team lunch caterer" },
];

/** The world every pack scenario starts from; each adds its own mail, chats and the rest. */
export function world(id: string, add: Omit<LifeWorld, "id" | "person"> = {}): LifeWorld {
  return { id, person: WEYL, ...add, contacts: [...CONTACTS, ...(add.contacts ?? [])] };
}
