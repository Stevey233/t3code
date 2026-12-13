import { describe, expect, it } from "vite-plus/test";

import { loadTranslations } from "./initializeI18n";
import zhStevey from "./zh.stevey.json";
import zhUpstream from "./translations/zh.json";

describe("web i18n zh overlay", () => {
  it("merges zh.stevey.json overrides over upstream zh.json", async () => {
    const zh = (await loadTranslations("zh")) as Record<string, unknown>;

    expect(zh["fe09c50e0d792292"]).toBe("现在");

    // Non-overridden key falls back to upstream translations/zh.json
    const upstreamOnlyKey = Object.keys(zhUpstream).find((key) => !(key in zhStevey));
    expect(upstreamOnlyKey).toBeDefined();
    expect(zh[upstreamOnlyKey!]).toBe(zhUpstream[upstreamOnlyKey as keyof typeof zhUpstream]);
  });
});
