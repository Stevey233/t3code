import { TrimmedNonEmptyString } from "@t3tools/contracts/baseSchemas";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import {
  ASK_USER_ASYNC_TOOL_NAME,
  SEND_TO_USER_MAX_LENGTH,
  SEND_TO_USER_TOOL_NAME,
} from "@t3tools/shared/toolOutput";
import * as Schema from "effect/Schema";
import * as McpSchema from "effect/ai/McpSchema";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";

import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

// Claude 5.1+ returns text written before a tool call only as a short summary; tool input arrives intact.
// It affects only the caller's thread, so read-only sandboxes and plan mode may use it.
const SendToUserTool = Tool.make(SEND_TO_USER_TOOL_NAME, {
  description:
    "Show the user a Markdown message in this thread, exactly as written, before your turn ends. Use it for content the user must read in full mid-turn, such as a draft, a code block, or what a question you are about to ask refers to. Don't repeat it in your reply.",
  parameters: Schema.Struct({
    message: Schema.String.check(
      Schema.isMinLength(1),
      Schema.isMaxLength(SEND_TO_USER_MAX_LENGTH),
    ).annotate({ description: "Markdown, shown verbatim." }),
  }),
  success: Schema.Struct({
    sentMessage: Schema.String,
    message: Schema.String,
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
  ],
})
  .annotate(Tool.Title, "Send a message to the user")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, false)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients)
  // Claude Code defers MCP tools behind ToolSearch; Anthropic says to declare this from the first request.
  .annotate(Tool.Meta, { "anthropic/alwaysLoad": true });

// The Claude adapter turns a successful call into a question card answered by a later user message.
const AskUserAsyncTool = Tool.make(ASK_USER_ASYNC_TOOL_NAME, {
  description:
    "Ask the user one to four questions without stopping your work. Returns at once; any reply arrives later as a new user message, during this turn or after it, or never. Use it when you can keep working meanwhile: pick a sensible default, name it in the question, and continue with it. Use AskUserQuestion only when no useful step remains until the user answers. Main agent only: a subagent's question is not shown, so put it in your report.",
  parameters: Schema.Struct({
    questions: Schema.Array(
      Schema.Struct({
        question: TrimmedNonEmptyString.annotate({
          description: "The full question, readable on its own.",
        }),
        header: Schema.optional(TrimmedNonEmptyString).annotate({
          description: "A short label, up to 12 characters.",
        }),
        options: Schema.optional(
          Schema.Array(
            Schema.Struct({
              label: TrimmedNonEmptyString,
              description: Schema.optional(TrimmedNonEmptyString),
            }),
          ).check(Schema.isMaxLength(4)),
        ).annotate({ description: "Suggested answers. The user can always write their own." }),
      }),
    ).check(Schema.isMinLength(1), Schema.isMaxLength(4)),
  }),
  success: Schema.Struct({ message: Schema.String }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
  ],
})
  .annotate(Tool.Title, "Ask the user without waiting")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, false)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenWithoutAsyncQuestions)
  .annotate(Tool.Meta, { "anthropic/alwaysLoad": true });

export const MessageToolkit = Toolkit.make(SendToUserTool, AskUserAsyncTool);
