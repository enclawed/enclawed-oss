// The device latches DIRTY when its host session ends without the authenticated clean close,
// so this process's own shutdown must always close it: on process exit, and on SIGINT /
// SIGTERM / SIGHUP whether or not the app handles the signal itself. A signal waits for the
// device's acknowledgement up to CLOSE_DEADLINE_MS, then sends the close without waiting; a
// signal nobody else handles is then re-raised, so the process ends as it would have. Only
// SIGKILL or a crash leaves the device dirty: that is the point.
const CLOSE_DEADLINE_MS = 1_500;

export type SessionClosers = Readonly<{
  /** Close, awaiting the device's acknowledgement. */
  closeAsync: () => Promise<void>;
  /** Close without waiting (idempotent; after closeAsync it does nothing). */
  closeSync: () => void;
}>;

/** Install the exit and signal hooks once per process. */
export function installSessionExit(c: SessionClosers, deadlineMs = CLOSE_DEADLINE_MS): void {
  process.once("exit", () => {
    try {
      c.closeSync();
    } catch {
      /* exiting anyway */
    }
  });
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    let closing = false;
    const onSig = () => {
      // Whether the app handles this signal itself (it then decides how the process ends).
      const others = process.listeners(sig).some((l) => l !== onSig);
      if (closing) {
        return;
      }
      closing = true;
      let timer: NodeJS.Timeout | undefined;
      const deadline = new Promise<void>((r) => {
        timer = setTimeout(r, deadlineMs);
      });
      void Promise.race([c.closeAsync().catch(() => undefined), deadline])
        .then(() => {
          clearTimeout(timer);
          try {
            c.closeSync();
          } catch {
            /* best effort */
          }
        })
        .finally(() => {
          if (!others) {
            process.removeListener(sig, onSig);
            process.kill(process.pid, sig);
          }
        });
    };
    // First in line: the app's own handler may end the process at once.
    process.prependListener(sig, onSig);
  }
}
