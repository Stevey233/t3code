import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  ProjectChoiceError,
  type ProjectChoiceInput,
  type ProjectChoiceResult,
} from "@t3tools/contracts/projectChoice";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as SqlClient from "effect/sql/SqlClient";

import * as ServerConfig from "../config.ts";
import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as TextGeneration from "../textGeneration/TextGeneration.ts";
import * as ManagedProjectFolders from "./ManagedProjectFolders.ts";
import {
  buildProjectChoicePrompt,
  parseProjectChoice,
  type ProjectCandidate,
  RECENT_TITLES,
} from "./projectChoicePrompt.ts";

/** Picks the project for a new thread from its first message, with the text generation model. */
export class ProjectChooser extends Context.Service<
  ProjectChooser,
  {
    readonly choose: (
      input: ProjectChoiceInput,
    ) => Effect.Effect<ProjectChoiceResult, ProjectChoiceError>;
  }
>()("t3/project/ProjectChooser") {}

const TIMEOUT = "15 seconds";

const make = Effect.gen(function* () {
  const projectStore = yield* ProjectStore.ProjectStoreV2;
  const managedFolders = yield* ManagedProjectFolders.ManagedProjectFolders;
  const settingsService = yield* ServerSettings.ServerSettingsService;
  const textGeneration = yield* TextGeneration.TextGeneration;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const config = yield* ServerConfig.ServerConfig;
  const sql = yield* SqlClient.SqlClient;
  // One fixed, empty folder: the model must not read a checkout, and Claude Code can keep an
  // entry for every folder it runs in.
  const cwd = path.join(config.providerStatusCacheDir, "project-choice");

  const readCandidates = Effect.gen(function* () {
    const projects = yield* Effect.filter(yield* projectStore.listShells(), (project) =>
      project.archivedAt == null
        ? Effect.map(managedFolders.isScratchProject(project.id), (isScratch) => !isScratch)
        : Effect.succeed(false),
    );
    const titles = yield* sql<{ readonly projectId: ProjectId; readonly title: string }>`
      SELECT project_id AS "projectId", title FROM (
        SELECT project_id, title, created_at,
          ROW_NUMBER() OVER (PARTITION BY project_id ORDER BY created_at DESC) AS position
        FROM orchestration_v2_projection_threads
        WHERE deleted_at IS NULL
          AND json_extract(payload_json, '$.lineage.relationshipToParent') IS NOT 'subagent'
          AND json_extract(payload_json, '$.lineage.sideChat') IS NOT 1
          AND json_extract(payload_json, '$.lineage.workflowStep') IS NOT 1
          AND json_type(payload_json, '$.delegatedFrom') IS NOT 'object'
      ) WHERE position <= ${RECENT_TITLES} ORDER BY created_at DESC`;
    return projects.map((project): ProjectCandidate => ({
      id: project.id,
      title: project.title,
      folder: project.workspaceRoot,
      includes: (project.trackedFolders ?? []).map((folder) => folder.name),
      recentTitles: titles.flatMap((row) => (row.projectId === project.id ? [row.title] : [])),
    }));
  });

  return ProjectChooser.of({
    choose: Effect.fn("ProjectChooser.choose")(
      function* (input) {
        const candidates = yield* readCandidates;
        const [first, ...rest] = candidates;
        if (first === undefined) {
          return yield* new ProjectChoiceError({
            message: "There are no projects to choose from.",
          });
        }
        if (rest.length === 0) return { confident: true, projectIds: [first.id] } as const;
        yield* fileSystem.makeDirectory(cwd, { recursive: true });
        // The one generation operation that takes a whole prompt and returns a plain string.
        const reply = yield* textGeneration.generateTranscriptionPostProcessing({
          cwd,
          prompt: buildProjectChoicePrompt(input, candidates),
          modelSelection: (yield* settingsService.getSettings).textGenerationModelSelection,
        });
        const choice = parseProjectChoice(reply.transcription, candidates);
        return (
          choice ??
          (yield* new ProjectChoiceError({ message: "The model did not name a known project." }))
        );
      },
      Effect.timeout(TIMEOUT),
      Effect.mapError((cause) =>
        cause._tag === "ProjectChoiceError"
          ? cause
          : new ProjectChoiceError({ message: "Could not choose a project.", cause }),
      ),
    ),
  });
});

export const layer = Layer.effect(ProjectChooser, make);
