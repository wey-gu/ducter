// D1210: this process becomes another run of Ducter, with the same pid (a service or a container keeps it).
import { dlopen, FFIType } from "bun:ffi";

/** Linux's SIGPWR and SIG_IGN, on every processor Ducter is built for. */
const SIGPWR = 30;
const SIG_IGN = 1;

/**
 * On Linux the engine stops its own threads with SIGPWR while it collects memory. One still on its way
 * when the program is replaced finds no handler any more, and the new one is killed before its first line
 * (about one switch in four, on a busy computer). Ignored, it is dropped; the new program sets its own.
 */
function dropOwnSignals(): void {
  for (const name of ["libc.so.6", "libc.so"]) {
    try {
      dlopen(name, { signal: { args: [FFIType.i32, FFIType.ptr], returns: FFIType.ptr } }).symbols.signal(SIGPWR, SIG_IGN as never);
      return;
    } catch {
      /* the other C library */
    }
  }
}

/** Returns only when it can't (Windows), or throws. */
export function startOver(argv: string[]): void {
  if (process.platform === "linux") dropOwnSignals();
  (process as unknown as { execve(file: string, argv: string[], env: NodeJS.ProcessEnv): void }).execve(argv[0]!, argv, process.env);
}
