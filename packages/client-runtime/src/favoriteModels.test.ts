import { ProjectId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import { expect, it } from "vite-plus/test";
import { resolveNewThreadModelSelection } from "./favoriteModels.ts";

const checkedAt = "2026-12-01T12:00:00Z";
const resetsAt = "2026-12-01T13:00:00Z";
function provider(driver: string, slug: string, usedPercent: number): ServerProvider {
  return {
    driver: ProviderDriverKind.make(driver),
    instanceId: ProviderInstanceId.make(driver),
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    models: [{ slug, name: slug, isCustom: false, capabilities: null }],
    slashCommands: [],
    skills: [],
    checkedAt,
    usageLimits: {
      checkedAt,
      windows: [{ id: "five_hour", kind: "session", label: "Session", usedPercent, resetsAt }],
    },
  };
}

it("seeds a limited draft with the next eligible favorite, respecting project bans and explicit picks", () => {
  const opus = provider("claudeAgent", "claude-opus-5-6", 100);
  const gpt = provider("codex", "gpt-6.3-astra", 20);
  const gemini = provider("antigravity", "gemini-4-neon", 10);
  const providers = [gemini, gpt, opus];
  const projectId = ProjectId.make("demo");
  const settings = {
    ...DEFAULT_SERVER_SETTINGS,
    providerInstances: Object.fromEntries(
      providers.map((p) => [p.instanceId, { driver: p.driver, enabled: true, config: {} }]),
    ),
    favorites: providers.map((p) => ({ provider: p.instanceId, model: p.models[0]!.slug })),
  };
  const defaultSelection = { instanceId: opus.instanceId, model: opus.models[0]!.slug };
  const input = {
    providers,
    defaultSelection,
    settings,
    projectId,
    now: Date.parse(checkedAt),
    fallbackSelection: null,
  };
  expect(resolveNewThreadModelSelection(input).selection?.instanceId).toBe(gpt.instanceId);
  expect(
    resolveNewThreadModelSelection({ ...input, explicitSelection: defaultSelection }).selection,
  ).toBe(defaultSelection);
  expect(resolveNewThreadModelSelection({ ...input, now: Date.parse(resetsAt) }).selection).toBe(
    defaultSelection,
  );
  const saved = {
    instanceId: gpt.instanceId,
    model: gpt.models[0]!.slug,
    options: [{ id: "effort", value: "high" }],
  };
  expect(resolveNewThreadModelSelection({ ...input, fallbackSelection: saved }).selection).toBe(
    saved,
  );
  expect(
    resolveNewThreadModelSelection({
      ...input,
      settings: {
        ...settings,
        favorites: [{ provider: opus.instanceId, model: opus.models[0]!.slug }],
      },
      fallbackSelection: saved,
    }).selection,
  ).toBe(saved);
  const limitedGPT = provider("codex", "gpt-6.3-astra", 100);
  const limited = {
    ...input,
    providers: [gemini, limitedGPT, { ...opus, usageLimits: gpt.usageLimits }],
    defaultSelection: { instanceId: gpt.instanceId, model: gpt.models[0]!.slug },
  };
  expect(resolveNewThreadModelSelection(limited).selection?.instanceId).toBe(opus.instanceId);
  const banned = {
    ...settings,
    projectSettingsOverrides: {
      [projectId]: { providerInstances: { [opus.instanceId]: { enabled: false } } },
    },
  };
  expect(
    resolveNewThreadModelSelection({ ...limited, settings: banned }).selection?.instanceId,
  ).toBe(gemini.instanceId);
  expect(
    resolveNewThreadModelSelection({
      ...input,
      providers: [opus, limitedGPT, { ...gemini, installed: false }],
    }).selection,
  ).toBe(defaultSelection);
});
