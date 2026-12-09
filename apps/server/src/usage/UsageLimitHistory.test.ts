import { describe, expect, it } from "@effect/vitest";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import * as DateTime from "effect/DateTime";

import { currentCycles, recordProviders, type SampleLog } from "./UsageLimitHistory.ts";

const HOUR = 60 * 60_000;
const T0 = Date.parse("2026-12-07T06:00:00.000Z");
const iso = (ms: number) => DateTime.formatIso(DateTime.makeUnsafe(ms));
const claude = ProviderInstanceId.make("claude");

const probe = (at: number, usedPercent: number, resetsAt: number) => [
  {
    instanceId: claude,
    usageLimits: {
      checkedAt: iso(at),
      windows: [
        {
          id: "seven_day",
          kind: "weekly",
          label: "Weekly",
          usedPercent,
          resetsAt: iso(resetsAt),
          windowDurationMins: 7 * 24 * 60,
        } satisfies ServerProviderUsageWindow,
      ],
    },
  },
];

describe("UsageLimitHistory", () => {
  it("records changes only and serves the window's current cycle", () => {
    const log: SampleLog = new Map();
    const firstReset = T0 + 168 * HOUR;
    recordProviders(log, probe(T0 + HOUR, 10, firstReset));
    // A repeat poll, with the reset time drifting as Codex's countdown does, adds nothing.
    expect(recordProviders(log, probe(T0 + 2 * HOUR, 10, firstReset + 30_000))).toEqual([]);
    recordProviders(log, probe(T0 + 3 * HOUR, 25, firstReset));
    // A new reset time starts a new cycle, even at the same percentage.
    const nextReset = firstReset + 168 * HOUR;
    recordProviders(log, probe(firstReset + HOUR, 25, nextReset));
    recordProviders(log, probe(firstReset + 2 * HOUR, 30, nextReset));

    expect(currentCycles(log, firstReset + 3 * HOUR)).toEqual({
      windows: [
        {
          instanceId: claude,
          windowId: "seven_day",
          resetsAt: iso(nextReset),
          samples: [
            { at: firstReset + HOUR, usedPercent: 25 },
            { at: firstReset + 2 * HOUR, usedPercent: 30 },
          ],
        },
      ],
    });
    // Once the latest cycle has passed its reset time, nothing is current.
    expect(currentCycles(log, nextReset + 1)).toEqual({ windows: [] });
  });
});
