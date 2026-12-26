import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  isClearComposerCommand,
  isForkComposerCommand,
  parseSideChatCommand,
} from "@t3tools/shared/composerTrigger";
import { isUsageLimitsCommand } from "@t3tools/shared/usageLimits";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { SignpostIcon } from "lucide-react";
import { useEffect } from "react";

import {
  type AutoProjectPhase,
  isAutoProjectDraft,
  setAutoProjectDraft,
  setAutoProjectPhase,
  useAutoProjectStore,
} from "~/autoProject";
import {
  composerDraftHasUserContent,
  type DraftId,
  useComposerDraftStore,
} from "~/composerDraftStore";
import { useStableCallback } from "~/hooks/useStableCallback";
import { moveDraftToProject } from "~/lib/moveDraftToProject";
import { readProject, useProjects } from "~/state/entities";
import { projectEnvironment } from "~/state/projects";
import { useAtomCommand } from "~/state/use-atom-command";
import { ProjectFavicon } from "../ProjectFavicon";
import { Button } from "../ui/button";
import { stackedThreadToast, toastManager } from "../ui/toast";
import type { ComposerBannerStackItem } from "./ComposerBannerStack";
import { holdComposerSend, watchComposerSendEdits } from "./preparingComposerImages";
import type { useComposerSend } from "./useComposerSend";

type OnSend = ReturnType<typeof useComposerSend>["onSend"];
type SendPhase = AutoProjectPhase<Parameters<OnSend>>;

function sendInProject(
  draftId: DraftId,
  project: EnvironmentProject,
  send: Parameters<OnSend>,
): void {
  if (!moveDraftToProject(draftId, project)) return setAutoProjectPhase(draftId, null);
  setAutoProjectDraft(draftId, false);
  setAutoProjectPhase(draftId, { kind: "send", projectId: project.id, send } satisfies SendPhase);
}

/** These act on the composer or the current thread; they start nothing in a project. */
const isLocalCommand = (prompt: string) =>
  isUsageLimitsCommand(prompt) ||
  isForkComposerCommand(prompt) ||
  isClearComposerCommand(prompt) ||
  parseSideChatCommand(prompt) !== null;

/** Wraps the composer's send: an automatic draft first finds its project, then sends there. */
export function useAutoProjectSend(input: {
  readonly draftId: DraftId | null;
  readonly environmentId: EnvironmentId;
  readonly environmentUnavailable: boolean;
  readonly activeProjectId: ProjectId | null;
  readonly routeThreadKey: string;
  readonly currentRouteThreadKeyRef: { readonly current: string | null };
  readonly onSend: OnSend;
}): OnSend {
  const { draftId, environmentId, activeProjectId, routeThreadKey, onSend } = input;
  const gt = useGT();
  const navigate = useNavigate();
  const chooseProject = useAtomCommand(projectEnvironment.choose, { reportFailure: false });
  const phase = useAutoProjectStore((state) =>
    draftId ? (state.phases[draftId] as SendPhase | undefined) : undefined,
  );
  const sendLatest = useStableCallback(onSend);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- sends only after the render where the draft is in its chosen project
  useEffect(() => {
    if (!draftId || phase?.kind !== "send" || phase.projectId !== activeProjectId) return;
    setAutoProjectPhase(draftId, null);
    // After the composer's later effects have synced its draft refs to this render.
    queueMicrotask(() => void sendLatest(...phase.send));
  }, [activeProjectId, draftId, phase, sendLatest]);

  const notifyUnsent = (draftId: DraftId) => {
    toastManager.add(
      stackedThreadToast({
        type: "warning",
        title: gt`Message not sent yet`,
        description: gt`You left while its project was being chosen. Open the draft to send it.`,
        actionProps: {
          children: gt`Open draft`,
          onClick: () => void navigate({ to: "/draft/$draftId", params: { draftId } }),
        },
      }),
    );
  };

  return async (...args) => {
    args[0]?.preventDefault();
    // Dictation has already saved the transcript, but the composer that queued it is gone.
    if (draftId && args[4]) return notifyUnsent(draftId);
    if (draftId && isAutoProjectDraft(draftId) && !args[3]) {
      const held = holdComposerSend(draftId);
      if (held) {
        if ((await held).status === "cancelled" || !isAutoProjectDraft(draftId)) return;
        // The shared composer may now hold another thread's attachments.
        if (input.currentRouteThreadKeyRef.current !== routeThreadKey) return notifyUnsent(draftId);
      }
    }
    const draft = draftId ? useComposerDraftStore.getState().getComposerDraft(draftId) : null;
    if (
      !draftId ||
      !draft ||
      !isAutoProjectDraft(draftId) ||
      // A page annotation belongs to the project whose page it is on.
      args[3] ||
      input.environmentUnavailable ||
      !composerDraftHasUserContent(draft) ||
      isLocalCommand(draft.prompt)
    ) {
      return onSend(...args);
    }
    if (phase?.kind === "choosing" || phase?.kind === "send") return;
    const [, dispatchMode, submissionIntent] = args;
    const send: Parameters<OnSend> = [undefined, dispatchMode, submissionIntent];
    setAutoProjectPhase(draftId, { kind: "choosing" });
    const finishWatching = watchComposerSendEdits(draftId);
    const result = await chooseProject({
      environmentId,
      input: {
        message: draft.prompt,
        attachmentNames: [...draft.images, ...draft.files].map((attachment) => attachment.name),
        ...(activeProjectId ? { currentProjectId: activeProjectId } : {}),
      },
    });
    const edited = finishWatching() !== "ready";
    // The user picked a project meanwhile, or discarded the draft.
    if (useAutoProjectStore.getState().phases[draftId]?.kind !== "choosing") return;
    if (edited) return setAutoProjectPhase(draftId, null);

    const choice = result._tag === "Success" ? result.value : null;
    const projects = (choice?.projectIds ?? []).flatMap(
      (projectId) => readProject({ environmentId, projectId }) ?? [],
    );
    const [project] = projects;
    const leftDraft = input.currentRouteThreadKeyRef.current !== routeThreadKey;
    if (choice?.confident && project && !leftDraft) return sendInProject(draftId, project, send);
    setAutoProjectPhase(draftId, {
      kind: "ask",
      projectIds:
        projects.length > 0
          ? projects.map(({ id }) => id)
          : activeProjectId
            ? [activeProjectId]
            : [],
      failed: project === undefined,
      send,
    } satisfies SendPhase);
    if (leftDraft) notifyUnsent(draftId);
  };
}

/** Asks which project an automatic draft is for. Choosing one sends the message. */
export function useAutoProjectBannerItem(
  draftId: DraftId | null,
  environmentId: EnvironmentId,
): ComposerBannerStackItem | null {
  const gt = useGT();
  const projects = useProjects();
  const phase = useAutoProjectStore((state) =>
    draftId ? (state.phases[draftId] as SendPhase | undefined) : undefined,
  );
  if (!draftId || phase?.kind !== "ask") return null;
  const choices = phase.projectIds.flatMap(
    (projectId) =>
      projects.find(
        (project) => project.id === projectId && project.environmentId === environmentId,
      ) ?? [],
  );
  return {
    id: "auto-project",
    variant: phase.failed ? "warning" : "info",
    icon: <SignpostIcon />,
    title: phase.failed ? gt`Couldn’t choose a project` : gt`Which project is this for?`,
    description: phase.failed ? gt`Send it here, or choose another project above.` : undefined,
    actions: choices.map((project) => (
      <Button
        key={project.id}
        size="xs"
        variant="outline"
        onClick={() => sendInProject(draftId, project, phase.send)}
      >
        <ProjectFavicon project={project} className="size-3.5 shrink-0" />
        <span className="max-w-32 truncate">{project.title}</span>
      </Button>
    )),
    dismissLabel: gt`Dismiss`,
    onDismiss: () => setAutoProjectPhase(draftId, null),
  };
}
