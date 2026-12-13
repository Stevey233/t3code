// oxlint-disable effecttsgo/node-builtin-import -- runs before the CLI runtime exists.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";

/**
 * Stevey's build: the desktop backend inherits a negative nice from an Electron
 * thread, and every agent, terminal and device tool it spawns would inherit it
 * too. Linux nice is per thread, so each existing thread is reset; threads made
 * later inherit 0 from their creator. A positive nice is the user's choice and stays.
 */
export function resetInheritedNice(): void {
  try {
    if (NodeOS.getPriority() >= 0) return;
  } catch {
    return;
  }
  let threads: ReadonlyArray<string>;
  try {
    threads = NodeFS.readdirSync("/proc/self/task");
  } catch {
    threads = ["0"];
  }
  for (const thread of threads) {
    try {
      NodeOS.setPriority(Number(thread), 0);
    } catch {
      // A thread that exited since the listing has nothing left to reset.
    }
  }
}
