const requestLimit = 6;
const queueLimit = 24;
const maxWaitMs = 2_000;

interface Admission {
  acquired: boolean;
  waitMs: number;
}

export function createPageSlots() {
  let active = 0;
  const waiting = new Set<(offerSlot: boolean) => boolean>();

  function acquire(signal: AbortSignal): Admission | Promise<Admission> {
    if (signal.aborted) return { acquired: false, waitMs: 0 };
    if (active < requestLimit) {
      active++;
      return { acquired: true, waitMs: 0 };
    }
    if (waiting.size >= queueLimit) return { acquired: false, waitMs: 0 };

    const start = performance.now();
    return new Promise((resolve) => {
      const cancel = () => { finish(false); };
      const timer = setTimeout(cancel, maxWaitMs);

      function finish(offerSlot: boolean) {
        waiting.delete(finish);
        clearTimeout(timer);
        signal.removeEventListener("abort", cancel);
        const elapsed = performance.now() - start;
        const acquired = offerSlot && elapsed < maxWaitMs && !signal.aborted;
        resolve({ acquired, waitMs: Math.round(elapsed) });
        return acquired;
      }

      waiting.add(finish);
      signal.addEventListener("abort", cancel, { once: true });
    });
  }

  function release() {
    // Hand off the occupied slot before a new request can claim it.
    for (const finish of waiting) {
      if (finish(true)) return;
    }
    active--;
  }

  return { acquire, release };
}
