import { expect, test, vi } from "vitest";
import { createPageSlots } from "./page-slots.ts";

test("hands off a slot immediately and skips expired waiters before their timers run", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const now = vi.spyOn(performance, "now").mockReturnValue(0);
  try {
    const { acquire, release } = createPageSlots();
    const signal = new AbortController().signal;
    for (let slot = 0; slot < 6; slot++) {
      expect(acquire(signal)).toEqual({ acquired: true, waitMs: 0 });
    }
    const expired = acquire(signal);
    now.mockReturnValue(1000);
    const next = acquire(signal);
    now.mockReturnValue(2000);
    release();
    const newcomer = acquire(signal);

    expect(newcomer).toBeInstanceOf(Promise);
    expect(await expired).toEqual({ acquired: false, waitMs: 2000 });
    expect(await next).toEqual({ acquired: true, waitMs: 1000 });
    release();
    expect(await newcomer).toEqual({ acquired: true, waitMs: 0 });
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    now.mockRestore();
    vi.useRealTimers();
  }
});
