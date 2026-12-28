// D1212: the demo's `/backup` (packages/protocol/src/backup.ts), standing wherever the scene says, for drawing the
// backup row, its page and its passphrase without a real place. Served by demo-move.ts, on the same port:
//   DUCTER_PORT=7797 DEMO_LANG=zh DEMO_MOVE=idle DEMO_BACKUP=off bun apps/web/demo-move.ts
// `/backup/demo?scene=<name>` goes to another scene, `/backup/demo` lists them, &still=1 stays there. The happy way
// walks by itself. A bucket's secret "wrong" is refused, "region" wants its region; the offer "Backup Disk" holds another Ducter's backups.
import { BACKUP_PATH, type Backing, type BackupPlace, type BackupVerb, type BackupView, type BackupWhy, type Flaws, type PlaceOffer, type PlacePick } from "@ducter/protocol/src/backup.ts";

const GB = 1024 ** 3;
export const offers = (zh: boolean): PlaceOffer[] => [
  { id: "icloud", kind: "drive", app: "icloud", name: zh ? "iCloud 云盘" : "iCloud Drive" },
  { id: "gd-1", kind: "drive", app: "google_drive", name: "Google Drive", account: "ada@example.com" },
  { id: "gd-2", kind: "drive", app: "google_drive", name: "Google Drive", account: "studio@example.com" },
  { id: "dropbox", kind: "drive", app: "dropbox", name: "Dropbox" },
  { id: "disk", kind: "disk", name: "Backup Disk", free: 812 * GB },
  { id: "nas", kind: "share", name: "home-nas", free: 3400 * GB },
];
export function placeOf(p: PlacePick, zh: boolean): BackupPlace {
  if ("bucket" in p) return { kind: "bucket", name: p.bucket.bucket || "ducter-backup", at: p.bucket.address || "https://example.r2.cloudflarestorage.com" };
  if ("folder" in p) return { kind: "folder", name: p.folder.split("/").filter(Boolean).at(-1) ?? "Backups", at: p.folder, here: true };
  const o = offers(zh).find((x) => x.id === p.offer) ?? offers(zh)[1]!;
  return { kind: o.kind, name: o.name, ...(o.app ? { app: o.app } : {}), ...(o.account ? { account: o.account } : {}), at: `/Users/ada/${o.name}/Ducter Backup` };
}

export function backupDemo(o: { zh: boolean; step: number; still: () => boolean; first?: string }) {
  const { zh } = o;
  const drive = placeOf({ offer: "gd-1" }, zh);
  const disk = placeOf({ offer: "disk" }, zh);
  const bucket = placeOf({ bucket: { address: "", bucket: "", id: "", secret: "" } }, zh);
  const folder = placeOf({ folder: zh ? "/Users/ada/Documents/备份" : "/Users/ada/Documents/Backups" }, zh);
  const words = ["K7PM-3XQD-R9TW-B4HN", "W8CE-6JYA-Q2VX-T5GK"];
  const hour = (h: number, m: number, days = 0) => {
    const d = new Date();
    d.setHours(h, m, 0, 0);
    return new Date(d.getTime() - days * 86_400_000).toISOString();
  };
  const last = { at: hour(3, 12), sent: 3.1 * 1024 ** 2 };
  const SIZE = Math.round(1.31 * GB);
  const off = (): BackupView => ({ backup: { at: "off", offers: offers(zh) } });
  const on = (place = drive, more: Partial<Extract<Backing, { at: "on" }>> = {}): BackupView => ({ backup: { at: "on", place, last, offers: offers(zh), ...more } });
  const WHYS: BackupWhy[] = ["unreachable", "not_there", "key_refused", "no_bucket", "full", "clock", "not_allowed", "another", "newer", "damaged", "bad_place", "region", "no_space", "failed"];
  const about = (w: BackupWhy) => (["unreachable", "key_refused", "no_bucket", "clock", "bad_place", "region"].includes(w) ? bucket : w === "not_there" || w === "another" ? disk : drive);

  const secret = zh ? "私人/体检报告.pdf" : "Private/check-up.pdf";
  const FLAWS: Record<string, Flaws> = {
    skipped: { skipped: { n: 1, some: [secret] } },
    lost: { lost: { n: 3, some: ["media/2026-10/beach.jpg", "media/2026-10/dinner.mov", "saved/logins.json"] } },
    gone: { gone: [hour(3, 12, 24)] },
    kept: { kept: hour(3, 12, 4) },
    kept_bucket: { kept: hour(3, 12, 4) },
    again: { again: { files: { n: 5, some: ["media/2026-12/scan.png", "media/2026-12/trip.mov", "saved/logins.json"] }, backups: [hour(3, 12)] } },
    again_one: { again: { files: { n: 1, some: ["media/2026-12/scan.png"] } } },
    all: { skipped: { n: 12, some: [secret, "apps/trip/", "media/2026-12/scan.png"] }, lost: { n: 3, some: ["media/2026-10/beach.jpg", "media/2026-10/dinner.mov", "saved/logins.json"] }, again: { files: { n: 2, some: ["media/2026-12/scan.png", "media/2026-12/trip.mov"] } }, gone: [hour(3, 12, 24), hour(3, 12, 31)], kept: hour(3, 12, 4) },
  };

  const SCENES: Record<string, () => BackupView> = {
    off,
    off_no_places: () => ({ backup: { at: "off", offers: [] } }),
    off_stopped: () => ({ backup: { at: "off", offers: offers(zh), left: { place: drive, last: hour(3, 12, 9) } } }),
    checking: () => ({ backup: { at: "checking", place: drive } }),
    checking_asks: () => ({ backup: { at: "checking", place: drive, asks: true } }),
    checking_change: () => ({ backup: { at: "checking", place: bucket, was: drive } }),
    passphrase: () => ({ backup: { at: "passphrase", place: drive, passphrase: words[0]! } }),
    passphrase_here: () => ({ backup: { at: "passphrase", place: folder, passphrase: words[0]! } }),
    passphrase_anew: () => ({ backup: { at: "passphrase", place: drive, passphrase: words[1]!, anew: true } }),
    passphrase_elsewhere: () => ({ backup: { at: "passphrase", place: drive } }),
    passphrase_fresh: () => ({ backup: { at: "passphrase", place: bucket, passphrase: words[1]!, fresh: true, was: drive } }),
    passphrase_fresh_off: () => ({ backup: { at: "passphrase", place: bucket, passphrase: words[1]!, fresh: true } }),
    passphrase_fresh_elsewhere: () => ({ backup: { at: "passphrase", place: bucket, fresh: true, was: drive } }),
    passphrase_unseen: () => ({ backup: { at: "passphrase", place: drive }, broke: { why: "failed", place: drive } }),
    first_starting: () => ({ backup: { at: "first", place: drive } }),
    first: () => ({ backup: { at: "first", place: drive, going: { done: Math.round(SIZE * 0.42), size: SIZE } } }),
    first_waiting: () => ({ backup: { at: "first", place: disk, trouble: { why: "not_there", since: hour(2, 0) } } }),
    on: () => on(),
    on_bucket: () => on(bucket),
    on_here: () => on(folder),
    on_now: () => on(drive, { going: { done: Math.round(SIZE * 0.8), size: SIZE } }),
    ...Object.fromEntries(WHYS.map((w) => [`failing_${w}`, () => on(about(w), { last: { ...last, at: hour(3, 12, 2) }, trouble: { why: w, since: hour(3, 10, 1) } })])),
    ...Object.fromEntries(WHYS.map((w) => [`failing_long_${w}`, () => on(about(w), { last: { ...last, at: hour(3, 12, 9) }, trouble: { why: w, since: hour(3, 10, 8), long: true } })])),
    ...Object.fromEntries(WHYS.map((w) => [`broke_${w}`, () => ({ ...off(), broke: { why: w, place: about(w), ...(w === "another" ? { last: hour(4, 2, 1) } : {}) } })])),
    ...Object.fromEntries(Object.entries(FLAWS).map(([k, flaws]) => [`flaws_${k}`, () => on(k === "kept_bucket" ? bucket : k === "kept" ? disk : drive, { flaws })])),
    broke_anew: () => ({ ...on(), broke: { why: "unreachable", place: bucket } }),
    broke_change: () => ({ ...on(), broke: { why: "key_refused", place: bucket } }),
  };
  const start = o.first ?? "off";
  if (!SCENES[start]) throw new Error(`DEMO_BACKUP is one of: ${Object.keys(SCENES).join(", ")}`);
  let view = SCENES[start]!();
  let ownKey = false; // the change on its way brings a passphrase of its own
  let still = false;
  let run = 0;
  const to = (v: BackupView) => void (view = v);
  function walk(...steps: (() => unknown)[]): void {
    const mine = ++run;
    if (still || o.still()) return;
    void (async () => {
      for (const s of steps) {
        await Bun.sleep(o.step);
        if (mine !== run) return;
        await s();
      }
    })();
  }
  const going = (put: (g: { done: number; size: number }) => BackupView, end: () => BackupView) => async () => {
    const mine = run;
    for (let i = 0; i <= 30 && mine === run; i++, await Bun.sleep(o.step / 6)) to(put({ done: Math.round((SIZE * i) / 30), size: SIZE }));
    if (mine === run) to(end());
  };
  const done = (place: BackupPlace) => on(place, { last: { at: new Date().toISOString(), sent: 106 * 1024 ** 2 } });

  function verb(v: BackupVerb, view0: BackupView): void {
    const b = view.backup;
    const now = b.at === "on" ? b.place : undefined;
    switch (v.do) {
      case "use": {
        const place = v.place ? placeOf(v.place, zh) : (view0.broke?.place ?? ("place" in b ? b.place : disk));
        const back = view;
        if (v.place) ownKey = !!v.fresh;
        const own = ownKey;
        to({ backup: { at: "checking", place, ...(now ? { was: now } : {}) } });
        if (v.place && "bucket" in v.place && v.place.bucket.secret === "wrong") return walk(() => to({ ...back, broke: { why: "key_refused", place } }));
        if (place.kind === "disk" && !v.beside) return walk(() => to({ ...back, broke: { why: "another", place, last: hour(4, 2, 1) } }));
        if (v.place && "bucket" in v.place && v.place.bucket.secret === "region" && !v.place.bucket.region) return walk(() => to({ ...back, broke: { why: "region", place } }));
        if (own) return walk(() => to({ backup: { at: "passphrase", place, passphrase: words[1]!, fresh: true, ...(now ? { was: now } : {}) } }));
        return walk(() => to(now ? done(place) : { backup: { at: "passphrase", place, passphrase: words[0]! } }));
      }
      case "cancel":
        return to((b.at === "checking" || b.at === "passphrase") && b.was ? on(b.was) : off()), walk();
      case "written":
        if (b.at !== "passphrase") return;
        if (!b.passphrase) return to({ backup: b, broke: { why: "failed", place: b.place } });
        if (b.anew) return to(on(b.place)), walk();
        to({ backup: { at: "first", place: b.place } });
        return walk(going((g) => ({ backup: { at: "first", place: b.place, going: g } }), () => done(b.place)));
      case "new_passphrase":
        if (b.at === "off" || b.at === "checking") return;
        return to({ backup: { at: "passphrase", place: b.place, passphrase: words[1]!, ...(b.at === "on" ? { anew: true } : b.at === "passphrase" ? { ...(b.anew ? { anew: true } : {}), ...(b.fresh ? { fresh: true } : {}), ...(b.was ? { was: b.was } : {}) } : {}) } }), walk();
      case "now":
        if (b.at !== "on" && b.at !== "first") return;
        return walk(going((g) => (b.at === "on" ? on(b.place, { going: g }) : { backup: { at: "first", place: b.place, going: g } }), () => done(b.place)));
      case "stop":
        return to({ backup: { at: "off", offers: offers(zh), ...("place" in b ? { left: { place: b.place, last: last.at } } : {}) } }), walk();
    }
  }

  return async (req: Request, url: URL): Promise<Response | undefined> => {
    if (url.pathname === `${BACKUP_PATH}/demo`) {
      const scene = url.searchParams.get("scene");
      if (scene && !SCENES[scene]) return new Response("no such scene\n", { status: 404 });
      if (scene) run++, (still = url.searchParams.get("still") === "1"), to(SCENES[scene]!());
      return Response.json({ scenes: Object.keys(SCENES), view });
    }
    if (url.pathname !== BACKUP_PATH) return undefined;
    if (req.method === "POST") {
      const before = view;
      view = { backup: view.backup }; // what broke belongs to the last try
      verb((await req.json()) as BackupVerb, before);
    }
    return Response.json(view, { headers: { "cache-control": "no-store" } });
  };
}
