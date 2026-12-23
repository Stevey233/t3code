import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { type DraftId, useComposerDraftStore } from "./composerDraftStore";
import { resolveStorage } from "./lib/storage";

/**
 * How far an automatic draft's send got. `ask` waits for the user to name the project; `send`
 * waits for the chat to render the draft in its project, which the send reads.
 */
export type AutoProjectPhase<Send = unknown> =
  | { readonly kind: "choosing" }
  | {
      readonly kind: "ask";
      readonly projectIds: ReadonlyArray<ProjectId>;
      readonly failed: boolean;
      readonly send: Send;
    }
  | { readonly kind: "send"; readonly projectId: ProjectId; readonly send: Send };

interface AutoProjectState {
  /** Drafts whose first message picks the project. The draft's own project is only a hint. */
  readonly draftIds: Readonly<Record<string, true>>;
  readonly phases: Readonly<Record<string, AutoProjectPhase>>;
}

export const useAutoProjectStore = create<AutoProjectState>()(
  persist((): AutoProjectState => ({ draftIds: {}, phases: {} }), {
    name: "t3code:auto-project-drafts:v1",
    storage: createJSONStorage(() =>
      resolveStorage(typeof window === "undefined" ? undefined : window.localStorage),
    ),
    partialize: ({ draftIds }) => ({ draftIds }),
  }),
);

export function isAutoProjectDraft(draftId: DraftId): boolean {
  return useAutoProjectStore.getState().draftIds[draftId] === true;
}

export function useIsAutoProjectDraft(draftId: DraftId | null): boolean {
  return useAutoProjectStore((state) => draftId !== null && state.draftIds[draftId] === true);
}

export function setAutoProjectPhase(draftId: DraftId, phase: AutoProjectPhase | null): void {
  useAutoProjectStore.setState((state) => {
    if (phase === null && state.phases[draftId] === undefined) return state;
    const { [draftId]: _previous, ...phases } = state.phases;
    return { phases: phase === null ? phases : { ...phases, [draftId]: phase } };
  });
}

/** Turning it off also drops a choice in progress: the user, or the choice, named the project. */
export function setAutoProjectDraft(draftId: DraftId, enabled: boolean): void {
  setAutoProjectPhase(draftId, null);
  if (isAutoProjectDraft(draftId) === enabled) return;
  const { getDraftSession } = useComposerDraftStore.getState();
  useAutoProjectStore.setState((state) => ({
    draftIds: Object.fromEntries([
      // Sent and discarded drafts leave here.
      ...Object.keys(state.draftIds)
        .filter((id) => id !== draftId && getDraftSession(id as DraftId) !== null)
        .map((id) => [id, true] as const),
      ...(enabled ? [[draftId, true] as const] : []),
    ]),
  }));
}

/** Thread details without the draft's stand-in project, which its first message may well replace. */
export const UNCHOSEN_PROJECT_DETAILS = {
  activeProjectName: undefined,
  activeProjectScripts: undefined,
  gitCwd: null,
  isGitRepo: false,
  offersWorkspaceModes: false,
  showOpenInPicker: false,
} as const;
