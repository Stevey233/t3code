import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { resolveModelFavoriteSlug } from "@t3tools/shared/serverSettings";
import {
  exhaustedUsageWindow,
  resolveNewThreadModelSelection as resolveDefault,
} from "@t3tools/shared/usageLimits";

// Only seed interactive drafts. Explicit picks, scheduled jobs and running threads keep their model.
const priority = [
  ["claudeAgent", /^claude-opus-/],
  ["codex", /^gpt-/],
  ["antigravity", /^gemini-/],
] as const;

export function resolveNewThreadModelSelection(
  input: Parameters<typeof resolveDefault>[0] & {
    restoreOptions?: (selection: ModelSelection) => ModelSelection;
  },
) {
  const { settings, providers, defaultSelection, explicitSelection } = input;
  if (!settings?.favorites?.length || !defaultSelection || explicitSelection)
    return resolveDefault(input);

  const source = providers.find((entry) => entry.instanceId === defaultSelection.instanceId);
  if (!exhaustedUsageWindow(source, input.now, defaultSelection.model)) {
    return { selection: defaultSelection, fallback: null };
  }
  const favorites = settings.favorites.map((favorite) => ({
    instanceId: favorite.provider,
    model: resolveModelFavoriteSlug(providers, favorite),
    provider: providers.find((entry) => entry.instanceId === favorite.provider),
  }));
  let matched = false;
  for (const [driver, pattern] of priority) {
    for (const { instanceId, model, provider } of favorites) {
      if (provider?.driver !== driver || !pattern.test(model)) continue;
      matched = true;
      if (
        provider.status === "error" ||
        provider.status === "disabled" ||
        !provider.models.some((entry) => entry.slug === model) ||
        settings.providerModelPreferences?.[instanceId]?.hiddenModels.includes(model)
      )
        continue;
      const configured = input.fallbackSelection;
      const fallbackSelection =
        configured?.instanceId === instanceId && configured.model === model
          ? configured
          : (input.restoreOptions?.({ instanceId, model }) ?? { instanceId, model });
      const result = resolveDefault({ ...input, fallbackSelection });
      if (result.fallback) return result;
    }
  }
  return resolveDefault(matched ? { ...input, fallbackSelection: null } : input);
}
