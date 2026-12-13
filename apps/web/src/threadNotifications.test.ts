import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const SOUND_SECONDS = 0.6;

const audio = {
  currentTime: 0,
  started: 0,
  context: undefined as FakeAudioContext | undefined,
  sources: [] as Array<{ onended: (() => void) | null }>,
  onSuspend: undefined as (() => void) | undefined,
};

class FakeAudioContext {
  state = "running";
  destination = {};
  constructor() {
    audio.context = this;
  }
  get currentTime() {
    return audio.currentTime;
  }
  resume() {
    this.state = "running";
    return Promise.resolve();
  }
  suspend() {
    this.state = "suspended";
    audio.onSuspend?.();
    return Promise.resolve();
  }
  decodeAudioData() {
    return Promise.resolve({ duration: SOUND_SECONDS });
  }
  createBufferSource() {
    const source = {
      buffer: null,
      onended: null as (() => void) | null,
      connect() {},
      start() {
        audio.started += 1;
      },
    };
    audio.sources.push(source);
    return source;
  }
}

async function loadUnlocked() {
  const notifications = await import("./threadNotifications");
  notifications.unlockNotificationAudio();
  return notifications;
}

beforeEach(() => {
  vi.resetModules();
  audio.currentTime = 0;
  audio.started = 0;
  audio.context = undefined;
  audio.sources = [];
  audio.onSuspend = undefined;
  vi.stubGlobal("AudioContext", FakeAudioContext);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ arrayBuffer: async () => new ArrayBuffer(0) })),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("playNotificationSound", () => {
  it("preloads both sounds on unlock and reuses them for playback", async () => {
    const { unlockNotificationAudio, playNotificationSound } = await loadUnlocked();
    expect(fetch).toHaveBeenCalledTimes(2);
    unlockNotificationAudio();
    await playNotificationSound("completion", () => true);
    await playNotificationSound("input", () => true);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(audio.started).toBe(2);
  });
  it("waits for the first desktop alert to open the output and suspends it afterward", async () => {
    vi.stubGlobal("window", { desktopBridge: {} });
    vi.stubGlobal(
      "OfflineAudioContext",
      class {
        decodeAudioData = FakeAudioContext.prototype.decodeAudioData;
      },
    );
    const { playNotificationSound } = await loadUnlocked();
    expect(audio.context).toBeUndefined();
    await playNotificationSound("completion", () => true);
    expect(audio.started).toBe(1);
    audio.sources[0]?.onended?.();
    expect(audio.context?.state).toBe("suspended");
    await playNotificationSound("input", () => true);
    expect(audio.started).toBe(2);
  });

  it("keeps the context suspended except while a sound plays", async () => {
    const unlocked = new Promise<void>((resolve) => {
      audio.onSuspend = resolve;
    });
    const { playNotificationSound } = await loadUnlocked();
    await unlocked;
    expect(audio.context?.state).toBe("suspended");

    await playNotificationSound("completion", () => true);
    expect(audio.context?.state).toBe("running");
    audio.currentTime = SOUND_SECONDS;
    audio.sources[0]?.onended?.();
    expect(audio.context?.state).toBe("suspended");

    await playNotificationSound("completion", () => true);
    expect(audio.started).toBe(2);
  });

  it("drops an alert that arrives before audio is unlocked", async () => {
    const notifications = await import("./threadNotifications");
    let unlock = () => {};
    vi.spyOn(FakeAudioContext.prototype, "resume").mockImplementation(
      () => new Promise<void>((resolve) => (unlock = resolve)),
    );
    notifications.unlockNotificationAudio();

    const played = notifications.playNotificationSound("completion", () => true);
    unlock();
    await played;

    expect(audio.started).toBe(0);
  });
});
