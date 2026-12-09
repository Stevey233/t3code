import * as Schema from "effect/Schema";

import { IsoDateTime, NonNegativeInt, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { ProviderInstanceId } from "./providerInstance.ts";

/** A window's used percentage as one probe read it; `at` is the probe's epoch milliseconds. */
export const UsageLimitHistorySample = Schema.Struct({
  at: NonNegativeInt,
  usedPercent: Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 100 })),
});
export type UsageLimitHistorySample = typeof UsageLimitHistorySample.Type;

/** Samples of one native provider window's current cycle, oldest first. */
export const UsageLimitHistoryWindow = Schema.Struct({
  instanceId: ProviderInstanceId,
  windowId: TrimmedNonEmptyString,
  resetsAt: IsoDateTime,
  samples: Schema.Array(UsageLimitHistorySample),
});
export type UsageLimitHistoryWindow = typeof UsageLimitHistoryWindow.Type;

export const UsageLimitHistory = Schema.Struct({
  windows: Schema.Array(UsageLimitHistoryWindow),
});
export type UsageLimitHistory = typeof UsageLimitHistory.Type;
