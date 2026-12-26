import type { ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import type { UsageLimitHistoryWindow } from "@t3tools/contracts/usageLimitHistory";

export interface LimitCyclePoint {
  readonly at: number;
  readonly remaining: number;
}

/** One window's cycle from its start to its reset, as the Usage page charts it. */
export interface LimitCycle {
  readonly start: number;
  readonly end: number;
  readonly now: number;
  /** Remaining percentage, holding each value until the next point; the last point is `now`. */
  readonly points: readonly LimitCyclePoint[];
  /** Where the last day's spending rate leads: to the reset, or to empty before it. */
  readonly projection: (LimitCyclePoint & { readonly exhausts: boolean }) | null;
}

// The server keys a cycle by its reset time, which Codex's countdown drifts by seconds.
const SAME_RESET_MS = 10 * 60_000;
const RATE_SPAN_MS = 24 * 60 * 60_000;
// A rate from a few minutes of samples swings too far to project days ahead.
const MIN_RATE_SPAN_MS = 60 * 60_000;

const remainingOf = (usedPercent: number) => 100 - Math.max(0, Math.min(100, usedPercent));

function remainingAt(points: readonly LimitCyclePoint[], at: number): number {
  let remaining = points[0]!.remaining;
  for (const point of points) {
    if (point.at > at) break;
    remaining = point.remaining;
  }
  return remaining;
}

export function limitCycle(
  window: ServerProviderUsageWindow,
  history: UsageLimitHistoryWindow | undefined,
  now: number,
): LimitCycle | null {
  if (!history || window.resetsAt === undefined || !window.windowDurationMins) return null;
  const end = Date.parse(window.resetsAt);
  const start = end - window.windowDurationMins * 60_000;
  if (!Number.isFinite(end) || now < start || now >= end) return null;
  const samples =
    Math.abs(Date.parse(history.resetsAt) - end) <= SAME_RESET_MS
      ? history.samples.filter((sample) => sample.at >= start && sample.at <= now)
      : [];
  const current = remainingOf(window.usedPercent);
  const points = [
    ...samples.map((sample) => ({ at: sample.at, remaining: remainingOf(sample.usedPercent) })),
    { at: now, remaining: current },
  ];
  const since = Math.max(points[0]!.at, now - RATE_SPAN_MS);
  if (current <= 0 || now - since < MIN_RATE_SPAN_MS) {
    return { start, end, now, points, projection: null };
  }
  // A provider can refill a window before its reset, which is not a negative spending rate.
  const rate = Math.max(0, (remainingAt(points, since) - current) / (now - since));
  const exhaustsAt = rate > 0 ? now + current / rate : Number.POSITIVE_INFINITY;
  const projection =
    exhaustsAt < end
      ? { at: exhaustsAt, remaining: 0, exhausts: true }
      : { at: end, remaining: Math.max(0, current - rate * (end - now)), exhausts: false };
  return { start, end, now, points, projection };
}
