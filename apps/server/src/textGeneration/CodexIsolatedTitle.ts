import { TextGenerationError } from "@t3tools/contracts/git";
import { compareSemverVersions, parseSemver } from "@t3tools/shared/semver";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { withCodexAppServerClient } from "../provider/CodexProvider.ts";

const decodeThread = Schema.decodeUnknownEffect(
  Schema.Struct({ thread: Schema.Struct({ id: Schema.String }) }),
);
const decodeSchema = Schema.decodeEffect(Schema.fromJsonString(Schema.Json));
const isTextGenerationError = Schema.is(TextGenerationError);

export const supportsIsolatedTitle = (version: string | null | undefined) =>
  version != null &&
  parseSemver(version) !== null &&
  compareSemverVersions(version, "0.180.0") >= 0;

export const generateIsolatedTitle = Effect.fn("CodexTextGeneration.generateIsolatedTitle")(
  function* (input: {
    readonly binaryPath: string;
    readonly environment: NodeJS.ProcessEnv;
    readonly cwd: string;
    readonly model: string;
    readonly effort: string;
    readonly serviceTier: string | undefined;
    readonly prompt: string;
    readonly schemaJson: string;
  }) {
    const { client, initialize } = yield* withCodexAppServerClient({
      binaryPath: input.binaryPath,
      environment: input.environment,
      cwd: input.cwd,
      launchArgs:
        "-c features.connectors=false -c features.plugins=false -c features.apps=false -c features.codex_hooks=false -c features.hooks=false -c daybreak=false -c sandbox_mode=read-only",
    });
    // The binary can change after discovery. Older servers silently ignore isolation fields.
    if (!supportsIsolatedTitle(initialize.userAgent.match(/\/([^\s]+)/u)?.[1])) return undefined;

    // The generated thread/start encoder drops experimental fields, including isolation.
    const { thread } = yield* client.raw
      .request("thread/start", {
        model: input.model,
        threadSource: "thread_title",
        ephemeral: true,
        isolatedDynamicTools: true,
        dynamicTools: [],
        environments: [],
        selectedCapabilityRoots: [],
        baseInstructions: "",
        developerInstructions: "",
      })
      .pipe(Effect.flatMap(decodeThread));

    const done = yield* Deferred.make<string, TextGenerationError>();
    let answer = "";
    yield* client.handleServerNotification("item/completed", ({ item }) =>
      Effect.sync(() => {
        if (item.type === "agentMessage") answer = item.text;
      }),
    );
    yield* client.handleServerNotification("turn/completed", ({ turn }) =>
      (turn.status === "completed" && answer
        ? Deferred.succeed(done, answer)
        : Deferred.fail(
            done,
            new TextGenerationError({
              operation: "generateThreadTitle",
              detail: turn.error?.message ?? "Codex returned no title.",
            }),
          )
      ).pipe(Effect.asVoid),
    );
    yield* client.request("turn/start", {
      threadId: thread.id,
      input: [{ type: "text", text: input.prompt }],
      effort: input.effort,
      ...(input.serviceTier ? { serviceTier: input.serviceTier } : {}),
      outputSchema: yield* decodeSchema(input.schemaJson),
    });
    return yield* Effect.raceFirst(Deferred.await(done), client.awaitTermination);
  },
  Effect.scoped,
  Effect.mapError((cause) =>
    isTextGenerationError(cause)
      ? cause
      : new TextGenerationError({
          operation: "generateThreadTitle",
          detail: "Codex could not generate a thread title.",
          cause,
        }),
  ),
);
