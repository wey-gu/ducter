// D1212 (design/backup.md "The store"): the two places a backup's pieces go, a folder and a bucket of our own fake S3.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Bucket, bucketAt, bucketStore, findBucket, folderStore, sign, StoreError, sweepFolder } from "../src/backup-store.ts";
import { fakeS3, type FakeS3 } from "./fake-s3.ts";

let dir: string;
const fakes: FakeS3[] = [];
const fake = (o?: Parameters<typeof fakeS3>[0]) => ((f) => (fakes.push(f), f))(fakeS3(o));
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), "ducter-store-"))));
afterEach(() => {
  for (const f of fakes.splice(0)) f.stop();
  rmSync(dir, { recursive: true, force: true });
});
const KEY = { id: "made-up-id", secret: "made-up-secret" };
const at = (f: FakeS3, more: Partial<Bucket> = {}): Bucket => ({ endpoint: f.url, bucket: "bk", region: "auto", prefix: "ducter-backup/", ...more });
const quick = { timeoutMs: 500, tries: 3, waitMs: 5 };
const why = (p: Promise<unknown>) => p.then(() => "fine", (e) => (e instanceof StoreError ? e.why : `not ours: ${e}`));

test("the signature is AWS's own published one", () => {
  // docs.aws.amazon.com, "Signature Calculations for the Authorization Header": GET Bucket (List Objects).
  const url = new URL("https://examplebucket.s3.amazonaws.com/?max-keys=2&prefix=J");
  const hash = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
  expect(sign({ method: "GET", url, hash, date: "20130524T000000Z", region: "us-east-1", id: ["AKIA", "IOSFODNN7EXAMPLE"].join(""), secret: ["wJalrXUtnFEMI", "K7MDENG", "bPxRfiCYEXAMPLEKEY"].join("/") })).toEndWith("Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7");
});

test("put, get, list and delete, in a folder and in a bucket, many pages of it", async () => {
  mkdirSync(join(dir, "ours"));
  for (const s of [folderStore(join(dir, "ours")), bucketStore(at(fake({ page: 7 })), KEY, quick)]) {
    expect(await s.list("p/")).toEqual([]);
    expect(await s.get("p/none")).toBeUndefined();
    const names = Array.from({ length: 30 }, (_, i) => `p/${i.toString(16).padStart(4, "0")}`);
    for (const n of names) await s.put(n, Buffer.from(n));
    await s.put("m/00000001-a", Buffer.from("中文 & <x>"));
    await s.put("m/00000001-a", Buffer.from("again"));
    const list = await s.list("p/");
    expect(list.map((x) => x.name).sort()).toEqual(names);
    expect(new Set(list.map((x) => x.size))).toEqual(new Set([names[0]!.length]));
    expect(Math.abs(list[0]!.at - Date.now())).toBeLessThan(60_000);
    expect((await s.list("m/")).map((x) => x.name)).toEqual(["m/00000001-a"]);
    expect(Buffer.from((await s.get("m/00000001-a"))!).toString()).toBe("again");
    await s.del(names[0]!);
    await s.del(names[0]!);
    expect(await s.get(names[0]!)).toBeUndefined();
  }
});

test("a store that wants the bucket in the host, or another region, is found by its own word", async () => {
  const hosted = fake({ hosted: true });
  const url = hosted.url.replace("127.0.0.1", "localhost"); // bk.localhost comes here too
  const found = await findBucket({ endpoint: url, bucket: "bk", region: "auto" }, KEY, quick);
  expect(found.hosted).toBe(true);
  const s = bucketStore({ ...found, prefix: "x/" }, KEY, quick);
  await s.put("p/1", Buffer.from("here"));
  expect([...hosted.all.keys()]).toEqual(["x/p/1"]);
  expect((await s.list("p/")).length).toBe(1);
  expect(await findBucket({ endpoint: fake({ region: "eu-made-1" }).url, bucket: "bk", region: "us-east-1" }, KEY, quick)).toMatchObject({ region: "eu-made-1" });
});

test("what the person pastes: the address with the bucket in it, without https, and each store's region", () => {
  const b = (address: string, bucket = "my-backups", region?: string) => bucketAt({ address, bucket, ...(region ? { region } : {}) });
  expect(b("https://abc123.r2.cloudflarestorage.com/my-backups")).toEqual({ endpoint: "https://abc123.r2.cloudflarestorage.com", bucket: "my-backups", region: "auto" });
  expect(b("abc123.eu.r2.cloudflarestorage.com ")).toMatchObject({ endpoint: "https://abc123.eu.r2.cloudflarestorage.com", region: "auto" });
  expect(b("https://my-backups.oss-cn-hangzhou.aliyuncs.com")).toEqual({ endpoint: "https://oss-cn-hangzhou.aliyuncs.com", bucket: "my-backups", region: "cn-hangzhou", hosted: true });
  expect(b("cos.ap-guangzhou.myqcloud.com", "made-up-1250000000")).toMatchObject({ region: "ap-guangzhou", hosted: true });
  expect(b("s3.us-west-004.backblazeb2.com")).toMatchObject({ region: "us-west-004" });
  expect(b("https://s3.eu-central-1.amazonaws.com")).toMatchObject({ region: "eu-central-1" });
  expect(b("http://192.168.1.9:9000")).toMatchObject({ endpoint: "http://192.168.1.9:9000", region: "us-east-1" });
  expect(b("http://nas.example:9000", "my-backups", "home-1")).toMatchObject({ region: "home-1" });
  for (const [a, k] of [["not an address", "bk1"], ["https://x.example/another/path", "bk1"], ["https://u:p@x.example", "bk1"], ["https://x.example", "no spaces here"], ["https://x.example", ""]]) expect(b(a!, k!)).toBeUndefined();
});

test("every refusal says why", async () => {
  const f = fake();
  const s = bucketStore(at(f), KEY, quick);
  const says = async (status: number, code: string) => ((f.refuse = () => [status, code]), await why(s.put("p/1", new Uint8Array(3))));
  expect(await says(403, "SignatureDoesNotMatch")).toBe("key_refused");
  expect(await says(403, "AccessDenied")).toBe("key_refused");
  expect(await says(403, "RequestTimeTooSkewed")).toBe("clock");
  expect(await says(404, "NoSuchBucket")).toBe("no_bucket");
  expect(await says(507, "XMinioStorageFull")).toBe("full");
  expect(await says(403, "QuotaExceeded")).toBe("full");
  expect(await says(409, "ObjectLockedByBucketPolicy")).toBe("locked");
  expect(await says(400, "Whatever")).toBe("failed");
  expect(await says(503, "SlowDown")).toBe("unreachable");
  f.refuse = undefined;
  expect(await why(bucketStore(at(f, { bucket: "other" }), KEY, quick).list("m/"))).toBe("no_bucket");
  expect(await why(bucketStore(at(f), { ...KEY, secret: "wrong" }, quick).get("key.json"))).toBe("key_refused");
  expect(await why(bucketStore(at(f, { endpoint: "http://127.0.0.1:9" }), KEY, quick).get("key.json"))).toBe("unreachable");
  // A sign-in page in the way (a hotel's network) is no empty bucket.
  const page = Bun.serve({ port: 0, fetch: () => new Response("<html>Welcome</html>") });
  expect(await why(bucketStore(at(f, { endpoint: `http://127.0.0.1:${page.port}` }), KEY, quick).list("m/"))).toBe("failed");
  page.stop(true);
});

test("one that is busy is asked again, one that never answers is given up on", async () => {
  const f = fake();
  let n = 0;
  f.refuse = () => (n++ % 3 ? undefined : n % 2 ? [503, "SlowDown"] : [429, "TooManyRequests"]);
  const s = bucketStore(at(f), KEY, quick);
  for (let i = 0; i < 9; i++) await s.put(`p/${i}`, new Uint8Array(3));
  expect((await s.list("p/")).length).toBe(9);
  f.refuse = () => "hang";
  const from = performance.now();
  expect(await why(bucketStore(at(f), KEY, { timeoutMs: 60, tries: 2, waitMs: 5 }).get("p/1"))).toBe("unreachable");
  expect(performance.now() - from).toBeLessThan(5000);
});

test("a folder that isn't there is not made, and one that takes nothing says so", async () => {
  const gone = folderStore(join(dir, "disk", "Ducter Backup"));
  for (const p of [gone.put("p/1", new Uint8Array(1)), gone.get("key.json"), gone.list("m/"), gone.del("p/1")]) expect(await why(p)).toBe("not_there");
  expect(existsSync(join(dir, "disk"))).toBe(false);
  const root = join(dir, "ours");
  mkdirSync(root);
  const s = folderStore(root);
  await s.put("m/1", new Uint8Array(1));
  if (process.getuid?.() !== 0) {
    chmodSync(root, 0o500);
    expect(await why(s.put("m/2", new Uint8Array(1)))).toBe("not_allowed");
    chmodSync(root, 0o700);
  }
  // One that doesn't say more of itself is still there: left out, it would count as lost.
  if (process.getuid?.() !== 0) {
    chmodSync(join(root, "m"), 0o600);
    expect((await s.list("m/")).map((x) => [x.name, x.size])).toEqual([["m/1", undefined]]);
    chmodSync(join(root, "m"), 0o700);
  }
  // What a kill left half written is no piece, and goes after a day.
  writeFileSync(join(root, ".sending-abc"), "half");
  expect((await s.list("")).map((x) => x.name)).toEqual([]);
  sweepFolder(root, Date.now());
  expect(readdirSync(root)).toContain(".sending-abc");
  utimesSync(join(root, ".sending-abc"), new Date(0), new Date(0));
  sweepFolder(root, Date.now());
  expect(readdirSync(root)).toEqual(["m"]);
});

test("a drive that took the content out of this computer: the names are enough, and one that is needed is asked for", async () => {
  const root = join(dir, "ours");
  mkdirSync(join(root, "p"), { recursive: true });
  writeFileSync(join(root, "p", ".abc.icloud"), "a stand-in");
  const s = folderStore(root, { waitMs: 60 });
  expect((await s.list("p/")).map((x) => x.name)).toEqual(["p/abc"]);
  expect(await why(s.get("p/abc"))).toBe("unreachable");
  // Deleted, it goes with its stand-in: else it would be listed for ever.
  await s.del("p/abc");
  expect(await s.list("p/")).toEqual([]);
});

test("a slow line isn't a silent one: what keeps arriving is waited for, and each try says that it is at it", async () => {
  let stops = false;
  const slow = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () =>
      new Response(
        new ReadableStream({
          async start(c) {
            for (let i = 0; i < 6; i++) c.enqueue(new Uint8Array(1000)), await Bun.sleep(40);
            if (!stops) c.close();
          },
        }),
      ),
  });
  let alive = 0;
  const s = bucketStore({ endpoint: `http://127.0.0.1:${slow.port}`, bucket: "bk", region: "auto", prefix: "" }, KEY, { timeoutMs: 120, tries: 2, waitMs: 5, alive: () => void alive++ });
  expect((await s.get("p/1"))?.length).toBe(6000);
  expect(alive).toBe(1);
  stops = true;
  expect(await why(s.get("p/1"))).toBe("unreachable");
  expect(alive).toBe(3);
  await slow.stop(true);
});
