import * as Schema from "effect/Schema";

import { ProjectId } from "./baseSchemas.ts";

/** Asks the text generation model which project a new thread's first message belongs in. */
export const ProjectChoiceInput = Schema.Struct({
  message: Schema.String,
  attachmentNames: Schema.Array(Schema.String),
  /** The project the user was in, which "this project" in the message refers to. */
  currentProjectId: Schema.optionalKey(ProjectId),
});
export type ProjectChoiceInput = typeof ProjectChoiceInput.Type;

export const ProjectChoiceResult = Schema.Struct({
  /** False when the user should confirm; the projects are then the likely ones, best first. */
  confident: Schema.Boolean,
  projectIds: Schema.NonEmptyArray(ProjectId),
});
export type ProjectChoiceResult = typeof ProjectChoiceResult.Type;

export class ProjectChoiceError extends Schema.TaggedError<ProjectChoiceError>()(
  "ProjectChoiceError",
  { message: Schema.String, cause: Schema.optional(Schema.Defect()) },
) {}
