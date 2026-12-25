import { isOldOp, type WorkerLink } from "@ducter/protocol/src/internal.ts";

/**
 * D1165: one of core's own questions to another of the person's computers (its folders, a clone, its GitHub
 * sign-in). Two answers are the same whatever was asked: it can't be reached, or its Ducter is from before
 * the question. Anything else that goes wrong is thrown, and what it means is the asker's to say.
 */
export async function askComputer<T>(link: WorkerLink | undefined, op: string, args: object, ms: number): Promise<T | "offline" | "old"> {
  if (!link?.online()) return "offline";
  try {
    return await link.call<T>(op, args, ms);
  } catch (err) {
    if ((err as { offline?: boolean }).offline) return "offline";
    if (isOldOp(err)) return "old";
    throw err;
  }
}
