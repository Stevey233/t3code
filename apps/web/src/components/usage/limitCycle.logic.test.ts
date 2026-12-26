import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { describe, expect, it } from "vite-plus/test";

import { limitCycle } from "./limitCycle.logic";

const HOUR = 60 * 60_000;
const START = Date.parse("2026-12-07T06:00:00.000Z");
const RESET = START + 168 * HOUR;
const iso = (ms: number) => new Date(ms).toISOString();
const window = (usedPercent: number) => ({
  id: "seven_day",
  kind: "weekly" as const,
  label: "Weekly",
  usedPercent,
  resetsAt: iso(RESET),
  windowDurationMins: 168 * 60,
});
const history = (resetsAt: number, samples: ReadonlyArray<[number, number]>) => ({
  instanceId: ProviderInstanceId.make("claude"),
  windowId: "seven_day",
  resetsAt: iso(resetsAt),
  samples: samples.map(([at, usedPercent]) => ({ at, usedPercent })),
});

describe("limitCycle", () => {
  it("projects the last day's rate to the reset, or to empty before it", () => {
    const now = START + 80 * HOUR;
    const slow = limitCycle(
      window(29),
      history(RESET + 30_000, [
        [START + 10 * HOUR, 5],
        [now - 24 * HOUR, 20],
      ]),
      now,
    );
    expect(slow?.points.at(-1)).toEqual({ at: now, remaining: 71 });
    // 9 points over the last 24 hours, 88 hours to go: 33 more.
    expect(slow?.projection).toEqual({ at: RESET, remaining: 38, exhausts: false });

    const fast = limitCycle(window(60), history(RESET, [[now - 24 * HOUR, 20]]), now);
    expect(fast?.projection).toEqual({ at: now + 24 * HOUR, remaining: 0, exhausts: true });

    const refilled = limitCycle(window(10), history(RESET, [[now - 24 * HOUR, 60]]), now);
    expect(refilled?.projection).toEqual({ at: RESET, remaining: 90, exhausts: false });
  });

  it("keeps the percentage bar when the server has no history", () => {
    expect(limitCycle(window(3), undefined, START + HOUR)).toBeNull();
  });

  it("ignores another cycle's samples and does not project from under an hour", () => {
    const now = START + 2 * HOUR;
    const cycle = limitCycle(window(3), history(RESET - 168 * HOUR, [[START - HOUR, 90]]), now);
    expect(cycle?.points).toEqual([{ at: now, remaining: 97 }]);
    expect(cycle?.projection).toBeNull();
  });
});
