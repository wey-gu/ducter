// What the container's log says at a start (design/box.md): that Ducter is ready and, while no
// device is connected, one code to connect the first; a fresh one when that runs out. The log is
// the one place a person with only their NAS's own container screen can read it.
import { CODE_TTL_MS, openDeviceAuth, type DeviceAuth } from "@ducter/core/src/auth.ts";
import type { T } from "./i18n.ts";

export interface ImageReady {
  t: T;
  name: string;
  port: number;
  dataDir: string;
  say?: (line: string) => void;
  later?: (fn: () => void, ms: number) => void;
}

export function sayImageReady(o: ImageReady): void {
  const say = o.say ?? ((s: string) => console.log(s));
  const later = o.later ?? ((fn: () => void, ms: number) => void (setTimeout(fn, ms) as { unref?: () => void }).unref?.());
  const code = () => {
    const auth: DeviceAuth = openDeviceAuth(o.dataDir);
    try {
      if (auth.list().length) return;
      say(o.t("image.code", { port: o.port, code: auth.createCode().code }));
    } finally {
      auth.close();
    }
    later(code, CODE_TTL_MS);
  };
  say(o.t("image.ready", { name: o.name }));
  code();
}
