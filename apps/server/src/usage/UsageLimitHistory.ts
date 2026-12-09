import { TrimmedNonEmptyString } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import type { UsageLimitHistory as UsageLimitHistoryResult } from "@t3tools/contracts/usageLimitHistory";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import * as ServerConfig from "../config.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";

/** Native provider limit windows over time, so the Usage page can chart each window's cycle. */
export class UsageLimitHistory extends Context.Service<
  UsageLimitHistory,
  { readonly read: Effect.Effect<UsageLimitHistoryResult> }
>()("t3/usage/UsageLimitHistory") {}

const FILE_NAME = "usage-limit-history.ndjson";
const RETAIN_MS = 35 * 24 * 60 * 60_000;
// Codex derives reset times from a countdown, so one cycle's reset time drifts by seconds.
const SAME_RESET_MS = 10 * 60_000;

const Sample = Schema.Struct({
  instanceId: ProviderInstanceId,
  windowId: TrimmedNonEmptyString,
  at: Schema.Finite,
  usedPercent: Schema.Finite,
  resetsAt: Schema.Finite,
});
type Sample = typeof Sample.Type;
const decodeSample = Schema.decodeUnknownOption(Schema.fromJsonString(Sample));

export type SampleLog = Map<string, Sample[]>;

/** Appends to `log` each window whose percentage or cycle changed, and returns what it added. */
export function recordProviders(
  log: SampleLog,
  providers: ReadonlyArray<Pick<ServerProvider, "instanceId" | "usageLimits">>,
): Sample[] {
  const added: Sample[] = [];
  for (const provider of providers) {
    const limits = provider.usageLimits;
    if (!limits || limits.unavailable) continue;
    const at = Date.parse(limits.checkedAt);
    if (!Number.isFinite(at)) continue;
    for (const window of limits.windows) {
      const resetsAt = window.resetsAt === undefined ? Number.NaN : Date.parse(window.resetsAt);
      if (!Number.isFinite(resetsAt)) continue;
      const key = `${provider.instanceId}\u0000${window.id}`;
      const samples = log.get(key) ?? [];
      const last = samples.at(-1);
      if (
        last &&
        (at < last.at ||
          (last.usedPercent === window.usedPercent &&
            Math.abs(last.resetsAt - resetsAt) <= SAME_RESET_MS))
      ) {
        continue;
      }
      const sample = {
        instanceId: provider.instanceId,
        windowId: window.id,
        at,
        usedPercent: window.usedPercent,
        resetsAt,
      };
      samples.push(sample);
      log.set(key, samples);
      added.push(sample);
    }
  }
  return added;
}

/** Each window's samples since its latest reset time was first seen; finished cycles are left out. */
export function currentCycles(log: SampleLog, now: number): UsageLimitHistoryResult {
  return {
    windows: [...log.values()].flatMap((samples) => {
      const last = samples.at(-1);
      if (!last || last.resetsAt <= now) return [];
      return [
        {
          instanceId: last.instanceId,
          windowId: last.windowId,
          resetsAt: DateTime.formatIso(DateTime.makeUnsafe(last.resetsAt)),
          samples: samples
            .filter((sample) => Math.abs(sample.resetsAt - last.resetsAt) <= SAME_RESET_MS)
            .map(({ at, usedPercent }) => ({ at, usedPercent })),
        },
      ];
    }),
  };
}

const encodeLines = (samples: ReadonlyArray<Sample>) =>
  samples.map((sample) => `${JSON.stringify(sample)}\n`).join("");

const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const config = yield* ServerConfig.ServerConfig;
  const registry = yield* ProviderRegistry.ProviderRegistry;
  const filePath = path.join(config.stateDir, FILE_NAME);
  const log: SampleLog = new Map();

  const loadedAt = yield* Clock.currentTimeMillis;
  const text = yield* fs.readFileString(filePath).pipe(Effect.orElseSucceed(() => ""));
  const lines = text.split("\n").filter((line) => line.length > 0);
  const kept = lines.flatMap((line) => {
    const sample = Option.getOrUndefined(decodeSample(line));
    return sample && sample.at >= loadedAt - RETAIN_MS ? [sample] : [];
  });
  for (const sample of kept) {
    const key = `${sample.instanceId}\u0000${sample.windowId}`;
    const samples = log.get(key);
    if (samples) samples.push(sample);
    else log.set(key, [sample]);
  }
  if (kept.length < lines.length) {
    yield* writeFileStringAtomically({ filePath, contents: encodeLines(kept) }).pipe(
      Effect.catch((error) =>
        Effect.logWarning("Could not prune usage limit history.", { error: String(error) }),
      ),
    );
  }

  const record = (providers: ReadonlyArray<ServerProvider>) => {
    const added = recordProviders(log, providers);
    if (added.length === 0) return Effect.void;
    return fs
      .writeFileString(filePath, encodeLines(added), { flag: "a" })
      .pipe(
        Effect.catch((error) =>
          Effect.logWarning("Could not write usage limit history.", { error: String(error) }),
        ),
      );
  };

  yield* registry.getProviders.pipe(Effect.flatMap(record));
  yield* registry.streamChanges.pipe(Stream.runForEach(record), Effect.forkScoped);

  return {
    read: Clock.currentTimeMillis.pipe(Effect.map((now) => currentCycles(log, now))),
  };
});

export const layer = Layer.effect(UsageLimitHistory, make);
