import { resolveNewThreadModelSelection as resolveFavorite } from "@t3tools/client-runtime/state/unstarted-thread-model";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { useComposerDraftStore } from "../composerDraftStore";

export function resolveNewThreadModelSelection(
  input: Parameters<typeof resolveFavorite>[0] & { carryModelSelection?: ModelSelection | null },
) {
  const store = useComposerDraftStore.getState();
  return resolveFavorite({
    ...input,
    defaultSelection:
      input.defaultSelection ??
      input.carryModelSelection ??
      (store.stickyActiveProvider
        ? store.stickyModelSelectionByProvider[store.stickyActiveProvider]
        : null) ??
      null,
    restoreOptions(selection) {
      const options = store.stickyOptionsByModelByProvider[selection.instanceId]?.[selection.model];
      return options?.length ? { ...selection, options } : selection;
    },
  });
}
