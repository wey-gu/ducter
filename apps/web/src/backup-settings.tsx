// D1212 (design/backup.md): 备份 / Backup in Settings › 你的设备 / Your devices: one row, then one page that
// says where backups stand. The door decides (backup-client.ts), backup-words.ts names the page; the card with
// the place keeps its spot from the first look at it to every night after, and only what changed comes in.
import type { ComponentChildren } from "preact";
import { useEffect, useRef } from "preact/hooks";
import type { Backing, BackupPlace, BackupVerb, PlacePick } from "@ducter/protocol/src/backup.ts";
import { tidySize } from "@ducter/protocol/src/tidy.ts";
import { A } from "./app.ts";
import { BackupClient } from "./backup-client.ts";
import { BucketHelp, homeFacts, PlaceFields, PlaceMark, Places, WhichOnes } from "./backup-places.tsx";
import { backupScreen, backupWhen, backupWhenIn, brokeKey, driveSaid, emptyForm, fieldOf, flawsSaid, formPick, passSaid, passWrong, rowFacts, sent, whySaid, type BackupAsk, type BackupScreen, type FlawSaid, type PlaceForm } from "./backup-words.ts";
import { BackRow, Btn, CodeToCopy, Fold, Notice, Toggle } from "./controls.tsx";
import { keepClauses } from "./format.ts";
import { GConfirm, GoRow, GRow, Group, Kept, Tile } from "./set-grid.tsx";

const t = (key: string, ...args: unknown[]) => A.L.t(key, ...args);
export const BACKUP_PANE = "backup";

/** On this page only, and gone when it closes: what is being typed or asked. */
const empty = () => ({ ask: {} as BackupAsk, form: emptyForm(), /** The new place gets a passphrase of its own. */ fresh: false, sure: "" as "" | "new" | "stop" });
export let BK = empty();
const put = (x: Partial<typeof BK>) => (Object.assign(BK, x), A.changed());

let client: BackupClient | undefined;
export const theBackup = () => client;
export function startBackup(base: () => URL, token: () => string | undefined) {
  client = new BackupClient(
    {
      async ask(verb, signal) {
        const tok = token();
        const r = await fetch(new URL("backup", base()), {
          method: verb ? "POST" : "GET",
          cache: "no-store",
          signal,
          headers: { ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...(verb ? { "content-type": "application/json" } : {}) },
          ...(verb ? { body: JSON.stringify(verb) } : {}),
        });
        return { status: r.status, data: await r.json().catch(() => undefined) };
      },
      now: () => Date.now(),
      after: (ms, f) => {
        const h = setTimeout(f, ms);
        return () => clearTimeout(h);
      },
      hidden: () => typeof document === "object" && document.visibilityState === "hidden",
    },
    () => A.changed(),
  );
  const back = () => client?.wake();
  document.addEventListener("visibilitychange", back);
  for (const e of ["online", "pageshow", "ducterresume"]) addEventListener(e, back);
}
export const useBackup = () => (useEffect(() => client?.watch(), []), client);
const say = async (v: BackupVerb) => (await client?.do(v)) ?? false;
const busy = (d: BackupVerb["do"]) => client?.doing === d;

async function use(place: PlacePick) {
  if (client?.doing || !(await say({ do: "use", place, ...(BK.fresh ? { fresh: true } : {}) }))) return;
  if ("bucket" in place) sent(BK.form);
  // A key that was refused is never offered again.
  if (client?.view?.broke?.why === "key_refused") BK.form.held = undefined;
  put({ ask: {} });
}

/** Next to another Ducter's: the door knows which place it just refused, or found taken in the night. */
const beside = async () => void ((await say({ do: "use", beside: true })) && put({ ask: {} }));
const Beside = () => <Btn kind="secondary" size="sm" label={t("bk.another.beside")} busy={busy("use")} onClick={beside} />;
const anew = () => (put({ sure: "", ask: { anew: true } }), void say({ do: "new_passphrase" }));

/** The row in Your devices: where backups stand, in one line. */
export function BackupRow({ open }: { open: () => void }) {
  const v = useBackup()?.view;
  if (!v) return null;
  return (
    <Group label={t("bk.row")}>
      <GoRow tile={<Tile art="app/art/set_folders.webp" />} title={t("bk.row")} {...rowFacts(A.L, v)} onClick={open} />
    </Group>
  );
}

// ---------- the page's pieces ----------

const Lead = ({ s }: { s: string }) => (
  <p class="bkp-lead">
    <Kept s={s} />
  </p>
);
const Foot = (p: { hint?: string; children: ComponentChildren }) => (
  <div class="mv-next">
    {p.children}
    {p.hint && (
      <small>
        <Kept s={p.hint} />
      </small>
    )}
  </div>
);

/** What a backup holds and what it doesn't, said wherever one is turned on. */
function What({ at }: { at?: string }) {
  return (
    <>
      {["in", "out"].map((k) => (
        <p key={k}>
          <b>{t(`bk.${k}`)}</b>
          <Kept s={t(`bk.${k}.what`)} />
        </p>
      ))}
      {at && (
        <p>
          <b>{t("bk.at")}</b>
          <span class="bkp-path">{at}</span>
        </p>
      )}
    </>
  );
}

const seeded = new WeakSet<BackupPlace>();
function Pick({ s }: { s: Extract<BackupScreen, { id: "places" | "folder" | "bucket" }> }) {
  const v = client!.view!;
  const b = v.backup;
  const offers = ("offers" in b && b.offers) || [];
  const w = s.broke;
  if (s.id !== "places") {
    const kind = s.id;
    const mine = w && w.place?.kind === kind ? w : undefined;
    // Opened by a try that ended before this page did: what was typed is on the door, but for the key.
    if (mine?.place && !BK.form.address && !BK.form.folder && !seeded.has(mine.place)) {
      seeded.add(mine.place);
      BK.form = { ...BK.form, ...(kind === "folder" ? { folder: mine.place.at } : { address: mine.place.at, bucket: mine.place.name }) };
    }
    const pick = formPick(kind, BK.form);
    const go = () => pick && void use(pick);
    // The store asked for it once: the field stays for the tries after.
    if (mine && fieldOf(mine.why, kind) === "region" && BK.form.region === undefined) BK.form = { ...BK.form, region: "" };
    return (
      <form onSubmit={(e) => (e.preventDefault(), go())}>
        {kind === "bucket" && (
          <div class="bkp-lead">
            <BucketHelp s={t("bk.bucket.how")} />
          </div>
        )}
        <section class="set-card bkp-form">
          <PlaceFields kind={kind} form={BK.form} set={(f: Partial<PlaceForm>) => put({ form: { ...BK.form, ...f } })} why={mine?.why} place={mine?.place} />
        </section>
        <Foot hint={BK.fresh ? t("bk.with.new.on") : undefined}>
          <Btn kind="primary" label={t("bk.use")} disabled={!pick} busy={busy("use")} onClick={go} />
        </Foot>
      </form>
    );
  }
  const why = w && whySaid(A.L, w.why, w.place, homeFacts(), true);
  const left = b.at === "off" ? b.left : undefined;
  return (
    <>
      <Lead s={t("bk.where.how")} />
      {why && (
        <Notice
          tone={w!.why === "another" ? "info" : "alert"}
          class="bkp-why"
          title={keepClauses(why.title)}
          body={keepClauses(why.how)}
          sub={w!.last ? t("bk.another.last", backupWhenIn(A.L, w!.last)) : undefined}
          actions={w!.why === "another" && <Beside />}
        />
      )}
      {left && !why && <Lead s={left.last ? t("bk.left", left.place.name, backupWhenIn(A.L, left.last)) : t("bk.left.none", left.place.name)} />}
      <Places offers={offers} onOffer={(o) => void use({ offer: o.id })} onFolder={() => put({ ask: { open: "folder", shut: brokeKey(v) } })} onBucket={() => put({ ask: { open: "bucket", shut: brokeKey(v) } })} />
      {/* By choice, and never what it starts as: there is one that opens what is there already. */}
      {(s.change || left) && (
        <Group label={t("bk.with.new")} class="bkp-fresh">
          <Toggle label={t("bk.with.new")} help={t("bk.with.new.line")} checked={BK.fresh} onChange={(on) => put({ fresh: on })} />
        </Group>
      )}
      <div class="bkp-what">
        <What />
      </div>
    </>
  );
}

/** The place, at the head of the card, from the first look at it on. */
const Head = ({ place }: { place: BackupPlace }) => <GRow cls="one-line" tile={<PlaceMark place={place} />} title={place.name} line={place.account ?? t(`bk.kind.${place.kind}`)} />;

function Bar({ done, size }: { done: number; size: number }) {
  const at = size ? Math.max(0, Math.min(1, done / size)) : 0;
  return (
    <div class="mv-bar" role="progressbar" aria-label={t("bk.progress")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(at * 100)}>
      <i style={{ transform: `scaleX(${at})` }} />
    </div>
  );
}

function Checking({ b }: { b: Extract<Backing, { at: "checking" }> }) {
  return (
    <>
      <Lead s={t("bk.checking.how")} />
      <Group label={t("bk.row")} class="bkp-card">
        <Head place={b.place} />
        <div class="chat-row bkp-now" aria-busy="true">
          <span class="grow" role="status">
            <b>
              <span class="spin sm" aria-hidden="true" />
              {t("bk.checking")}
            </b>
          </span>
        </div>
      </Group>
      {b.asks && <Notice body={keepClauses(t("bk.asks", homeFacts().computer))} />}
      {b.was && <Lead s={t("bk.checking.was", b.was.name)} />}
      <Foot>
        <Btn kind="secondary" label={t("bk.cancel")} busy={busy("cancel")} onClick={() => (put({ ask: b.was ? {} : { open: "places" } }), void say({ do: "cancel" }))} />
      </Foot>
    </>
  );
}

type Ended = Extract<BackupScreen, { id: "pass" | "status" }>["broke"];
/** A new passphrase that didn't come to be: said where it was asked for. */
function NotAnew({ w }: { w: Ended }) {
  const said = passWrong(A.L, w, !!BK.ask.anew, homeFacts());
  return said ? <Notice tone="alert" title={keepClauses(said.title)} body={keepClauses(said.how)} /> : null;
}

function Pass({ b, broke }: { b: Extract<Backing, { at: "passphrase" }>; broke: Ended }) {
  const { computer } = homeFacts();
  const written = () => (put({ ask: {} }), void say({ do: "written" }));
  const said = passSaid(A.L, b);
  // Nothing has changed yet: the way back to how it was.
  const no = b.fresh && <Btn kind="text" label={t("bk.cancel")} busy={busy("cancel")} onClick={() => (put({ ask: {} }), void say({ do: "cancel" }))} />;
  if (!b.passphrase)
    return (
      <>
        <Lead s={said.lead} />
        <NotAnew w={broke} />
        <Foot>
          <Btn kind="primary" label={t("bk.pass.new")} busy={busy("new_passphrase")} onClick={anew} />
          <Btn kind="text" label={t("bk.pass.done")} busy={busy("written")} onClick={written} />
          {no}
        </Foot>
      </>
    );
  return (
    <>
      <Lead s={said.lead} />
      <NotAnew w={broke} />
      <section class="set-card mv-carry long bkp-pass">
        <div class="mv-field">
          <span class="k">{t("bk.pass.label")}</span>
          <CodeToCopy code={b.passphrase} label={t("bk.pass.label")} />
        </div>
      </section>
      <div class="bkp-what">
        <p class="strong">
          <Kept s={t("bk.pass.lost")} />
        </p>
        <p>
          <Kept s={t("bk.pass.keep", computer)} />
        </p>
        {said.old && (
          <p>
            <Kept s={said.old} />
          </p>
        )}
      </div>
      {b.place.here && <Notice body={keepClauses(t("bk.here", computer))} />}
      <Foot hint={t("bk.pass.hint")}>
        <Btn kind="primary" label={t("bk.pass.done")} busy={busy("written")} onClick={written} />
        {no}
      </Foot>
    </>
  );
}

/** One thing that isn't as it should be, under the last backup: what, how much and what helps; which ones, on demand. */
function Flaw({ x }: { x: FlawSaid }) {
  return (
    <div class={`chat-row bkp-flaw${x.loud ? "" : " quiet"}`}>
      <span class="grow">
        <b>
          <Kept s={x.title} />
        </b>
        <small>
          <Kept s={x.how} />
        </small>
        {x.names && <WhichOnes names={x.names} about={x.title} />}
      </span>
    </div>
  );
}

function Status({ b, broke }: { b: Extract<Backing, { at: "first" | "on" }>; broke: Ended }) {
  const f = homeFacts();
  const first = b.at === "first";
  const going = b.going;
  const bad = b.trouble;
  const why = bad && !going ? whySaid(A.L, bad.why, b.place, f) : undefined;
  // What only the form can put right: another key, or the region.
  const inForm = b.place.kind === "bucket" && (bad?.why === "key_refused" || bad?.why === "region") ? bad.why : undefined;
  const reform = () => put({ ask: { open: "bucket" }, fresh: false, form: { ...emptyForm(), address: b.place.at, bucket: b.place.name, ...(inForm === "region" ? { region: "" } : {}) } });
  const now = (kind: "secondary" | "text", key: string) => <Btn kind={kind} size="sm" label={t(key)} busy={busy("now") || !!client?.making} onClick={() => void say({ do: "now" })} />;
  const title = first ? t(why ? "bk.first.wait" : "bk.first.now") : t(going ? "bk.going.title" : "bk.last");
  const line = first ? (why ? undefined : t("bk.first.soon")) : backupWhen(A.L, b.last.at);
  return (
    <>
      <Lead s={t(first && !why ? "bk.first.how" : "bk.on.how")} />
      <Group label={t("bk.row")} class="bkp-card">
        <Head place={b.place} />
        <div class={`chat-row one-line bkp-now${going ? " going" : ""}`} aria-busy={!!going}>
          <span class="grow">
            <b>
              {title}
              {!!going?.size && <small>{t("bk.going", tidySize(going.done), tidySize(going.size))}</small>}
            </b>
            {going ? <Bar {...going} /> : line && <small>{line}</small>}
          </span>
          {!going && !why && !first && now("secondary", "bk.do")}
        </div>
        {why && (
          <div class={`chat-row bkp-bad${bad!.long ? " long" : ""}`}>
            <span class="grow">
              <b>
                <Kept s={why.title} />
              </b>
              <small>
                <Kept s={why.how} />
              </small>
              <small>
                <Kept s={t("bk.since", backupWhenIn(A.L, bad!.since))} />
              </small>
            </span>
            {bad!.why === "another" ? <Beside /> : inForm ? <Btn kind="secondary" size="sm" label={t(inForm === "region" ? "bk.reregion" : "bk.rekey")} onClick={reform} /> : now("secondary", "bk.again")}
          </div>
        )}
        {b.at === "on" && flawsSaid(A.L, b.flaws, b.place, f).map((x) => <Flaw key={x.id} x={x} />)}
      </Group>
      {/* 昨晚 / Last night means its folder here: from there on it is the drive's own app. */}
      {b.place.kind === "drive" && !why && (
        <div class="bkp-what">
          <p>
            <Kept s={driveSaid(A.L, first, b.place.name, f.computer)} />
          </p>
        </div>
      )}
      <NotAnew w={broke} />
      {b.place.here && <Notice body={keepClauses(t("bk.here", f.computer))} />}
      <Group label={t("bk.row")} class="bkp-acts">
        {BK.sure === "new" ? (
          <GConfirm title={t("bk.new")} ask={t("bk.new.ask")} more={t("bk.new.leak")} keep={t("bk.new.keep")} go={t("bk.new.go")} onKeep={() => put({ sure: "" })} onGo={anew} />
        ) : (
          <GoRow tile={null} title={t("bk.new")} line={t("bk.new.line")} onClick={() => put({ sure: "new" })} />
        )}
        <GoRow tile={null} title={t("bk.change")} line={t("bk.change.line")} onClick={() => put({ ask: { open: "places", shut: brokeKey(client?.view) }, fresh: false, sure: "" })} />
        {BK.sure === "stop" ? (
          <GConfirm title={t("bk.stop")} ask={t("bk.stop.ask", b.place.name)} keep={t("bk.stop.keep")} go={t("bk.stop.go")} onKeep={() => put({ sure: "" })} onGo={() => (put({ sure: "", ask: {} }), void say({ do: "stop" }))} />
        ) : (
          <GoRow tile={null} title={t("bk.stop")} line={t("bk.stop.line", b.place.name)} onClick={() => put({ sure: "stop" })} />
        )}
      </Group>
      <Fold title={t("bk.what")}>
        <div class="bkp-what in">
          <What at={b.place.at} />
        </div>
      </Fold>
    </>
  );
}

const titleOf = (s: BackupScreen, b: Backing) =>
  s.id === "places" ? t("bk.where")
  : s.id === "folder" ? t("bk.folder.title")
  : s.id === "bucket" ? t("bk.bucket.title")
  : s.id === "pass" && b.at === "passphrase" ? passSaid(A.L, b).title
  : t("bk.row");

export function BackupSettings({ close }: { close: () => void }) {
  const c = useBackup();
  // Closed, nothing typed here stays, and it opens where the door stands.
  useEffect(() => () => void (BK = empty()), []);
  const h2 = useRef<HTMLHeadingElement>(null);
  const v = c?.view;
  const s = v && backupScreen(v, BK.ask);
  const title = s ? titleOf(s, v.backup) : "";
  const was = useRef("");
  useEffect(() => {
    // What had the focus went with its page: the new one is read from its title.
    if (was.current && was.current !== title && (!document.activeElement || document.activeElement === document.body)) h2.current?.focus({ preventScroll: true });
    was.current = title;
  }, [title]);
  if (!c || !v || !s) return null;
  const b = v.backup;
  const inForm = s.id === "folder" || s.id === "bucket";
  const change = "change" in s && s.change;
  const back = () => {
    if (inForm) return put({ ask: { open: "places", shut: brokeKey(v) } });
    if (change) return put({ ask: { shut: brokeKey(v) } });
    close();
  };
  return (
    <section class="set devices mv-set bkp-set" data-doing={c.doing}>
      <BackRow label={t(inForm ? "bk.where" : change ? "bk.row" : "devices.title")} onClick={back} />
      <h2 class="set-title" ref={h2} tabIndex={-1}>
        {title}
      </h2>
      <div class="bkp-body" key={s.id === "checking" ? "status" : s.id}>
        {"change" in s ? <Pick s={s} /> : b.at === "checking" ? <Checking b={b} /> : b.at === "passphrase" ? <Pass b={b} broke={"broke" in s ? s.broke : undefined} /> : b.at !== "off" ? <Status b={b} broke={"broke" in s ? s.broke : undefined} /> : null}
      </div>
      {(c.quiet || c.missed) && (
        <p class="bkp-heard" role="status">
          {c.quiet ? t("bk.quiet", homeFacts().computer) : t("arr.missed")}
        </p>
      )}
    </section>
  );
}
