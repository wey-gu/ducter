// Ducter's own container image (design/box.md, docker/). The image carries one file that says so:
// known, never guessed from a container's traces.
import { existsSync } from "node:fs";

export const IMAGE_MARK = "/etc/ducter-image";
/** The person's one folder in the image: mounted once, everything that is theirs. */
export const IMAGE_DATA = "/data";

let known: boolean | undefined;
export const inImage = (): boolean => (known ??= process.platform === "linux" && existsSync(IMAGE_MARK));
