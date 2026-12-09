import { AuthDiagnosticsReadScope } from "@t3tools/contracts/auth";
import type { LimitPoolWindow } from "@t3tools/shared/usageLimits";
import { useGT, useMessages } from "gt-react";
import { TicketIcon } from "lucide-react";
import { createContext } from "react";

import { usePrimarySettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { useEnvironmentQueryData } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { formatDayAwareTimestamp, formatUpcomingTimestamp } from "../../timestampFormat";
import { limitCycle, type LimitCycle, type LimitCyclePoint } from "./limitCycle.logic";

/** The cycle a pool's only segment charts; null keeps upstream's bar. */
export const LimitCycleContext = createContext<LimitCycle | null>(null);

/** A single native account's window is charted from the history its server records. */
export function usePoolLimitCycle(pool: LimitPoolWindow, now: number): LimitCycle | null {
  const member = pool.columns.length === 1 ? pool.members[0] : undefined;
  const environmentId = member?.account.environments[0]?.environmentId ?? null;
  const input = member?.account.redeem?.input;
  const instanceId = input && "instanceId" in input ? input.instanceId : null;
  // Older servers and sessions without diagnostics access have no history to read.
  const canRead = useEnvironmentScope(environmentId, AuthDiagnosticsReadScope);
  const charted = member && environmentId !== null && instanceId !== null && canRead;
  const history = useEnvironmentQueryData(
    charted ? serverEnvironment.usageLimitHistory({ environmentId, input: {} }) : null,
  );
  if (!charted) return null;
  const samples = history?.windows.find(
    (window) => window.instanceId === instanceId && window.windowId === member.window.id,
  );
  return limitCycle(member.window, samples, now);
}

/** Where the cycle's spending leads, or when it ran out. */
export function LimitCycleNote({ cycle }: { readonly cycle: LimitCycle }) {
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const { now, points, projection } = cycle;
  const iso = (at: number) => new Date(at).toISOString();
  if (projection) {
    return (
      <span
        className={cn(
          "text-xs tabular-nums",
          projection.exhausts ? "text-warning-foreground" : "text-muted-foreground",
        )}
      >
        {projection.exhausts
          ? gt`Runs out ${{
              when: formatUpcomingTimestamp(iso(projection.at), timestampFormat, now, undefined, m),
            }} at this pace`
          : gt`${{ remaining: Math.round(projection.remaining) }}% left at reset at this pace`}
      </span>
    );
  }
  // Seen empty by an earlier probe, so the history knows when it ran out.
  const ranOutAt = points.find((point) => point.remaining <= 0 && point.at < now)?.at;
  if (ranOutAt === undefined) return null;
  return (
    <span className="text-xs text-muted-foreground tabular-nums">
      {gt`Ran out ${{
        when: formatDayAwareTimestamp(iso(ranOutAt), timestampFormat, now, undefined, m),
      }}`}
    </span>
  );
}

/**
 * A window's remaining quota across its cycle. The dashed diagonal is even spending, and the
 * dashed tail continues the last day's rate. The SVG stretches to its box, so the dot and
 * markers are HTML positioned in percentages to stay round.
 */
export function LimitCycleChart({
  cycle,
  color,
  refillIn,
  credits,
}: {
  readonly cycle: LimitCycle;
  readonly color: string;
  readonly refillIn: string | null;
  readonly credits: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const x = (at: number) => ((at - cycle.start) / (cycle.end - cycle.start)) * 100;
  const y = (remaining: number) => 100 - remaining;
  const { points, projection } = cycle;
  const first = points[0]!;
  const last = points.at(-1)!;
  const line = steps(points, x, y);
  const nowX = x(cycle.now);
  return (
    <div className="flex w-full flex-col gap-1">
      <div className="relative h-14 w-full">
        <svg
          aria-hidden
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 size-full overflow-visible"
        >
          <line
            x1={0}
            y1={100}
            x2={100}
            y2={100}
            className="stroke-border"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
          <line
            x1={0}
            y1={0}
            x2={100}
            y2={100}
            className="stroke-muted-foreground"
            strokeOpacity={0.5}
            strokeDasharray="2 3"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
          <path d={`${line}V100H${x(first.at)}Z`} fill={color} fillOpacity={0.12} />
          <path
            d={line}
            fill="none"
            stroke={color}
            strokeWidth={1.75}
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
          {projection ? (
            <path
              d={`M${nowX} ${y(last.remaining)}L${x(projection.at)} ${y(projection.remaining)}`}
              fill="none"
              stroke={color}
              strokeOpacity={0.7}
              strokeWidth={1.5}
              strokeDasharray="4 3"
              vectorEffect="non-scaling-stroke"
            />
          ) : null}
          <line
            x1={nowX}
            y1={0}
            x2={nowX}
            y2={100}
            className="stroke-foreground"
            strokeOpacity={0.18}
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {projection?.exhausts ? (
          <span
            aria-hidden
            className="absolute size-2 -translate-1/2 rounded-full border-2 border-warning bg-background"
            style={{ left: `${x(projection.at)}%`, top: "100%" }}
          />
        ) : null}
        <span
          aria-hidden
          className="absolute size-2.5 -translate-1/2 rounded-full ring-2 ring-background"
          style={{ left: `${nowX}%`, top: `${y(last.remaining)}%`, backgroundColor: color }}
        />
      </div>
      <div className="relative flex h-3.5 items-center justify-between text-2xs leading-none whitespace-nowrap text-muted-foreground tabular-nums">
        <span>
          {formatDayAwareTimestamp(
            new Date(cycle.start).toISOString(),
            timestampFormat,
            cycle.now,
            undefined,
            m,
          )}
        </span>
        {nowX > 15 && nowX < 75 ? (
          <span className="absolute -translate-x-1/2" style={{ left: `${nowX}%` }}>
            {gt({ context: "the current time on a usage chart" })`now`}
          </span>
        ) : null}
        <span className="inline-flex items-center gap-1.5">
          {refillIn}
          {credits ? (
            <span className="inline-flex items-center gap-0.5 font-semibold text-foreground">
              <TicketIcon className="size-3" aria-hidden />
              {credits}
            </span>
          ) : null}
        </span>
      </div>
    </div>
  );
}

/** Each value holds until the next point: usage only moves when a probe sees it. */
function steps(
  points: readonly LimitCyclePoint[],
  x: (at: number) => number,
  y: (remaining: number) => number,
): string {
  const [first, ...rest] = points;
  let path = `M${x(first!.at)} ${y(first!.remaining)}`;
  for (const point of rest) path += `H${x(point.at)}V${y(point.remaining)}`;
  return path;
}
