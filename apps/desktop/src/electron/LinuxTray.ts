// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- The tray works outside the Effect runtime: it starts before it and handles Electron events.
/**
 * A tray icon on Linux. Closing the main window hides it while a
 * StatusNotifier host shows this process's icon, so T3 keeps running; without
 * a visible tray, close behaves as upstream. `--hidden` starts T3 in the tray
 * without the window.
 */
import * as NodeChildProcess from "node:child_process";
import * as NodePath from "node:path";
import { app, Menu, nativeImage, Tray, type BrowserWindow, type Event } from "electron";

let tray: Tray | null = null;
let mainWindow: BrowserWindow | null = null;
let quitting = false;
// Set by install(), which main.ts calls only on Linux.
let installed = false;
let startHidden = false;
let hiddenStartConsumed = false;
let maximizeOnShow: BrowserWindow | null = null;

/** A hidden window reports normal bounds until its first show restores maximization. */
export const awaitingMaximize = (window: BrowserWindow) =>
  (startHidden && !hiddenStartConsumed) || window === maximizeOnShow;

const busJson = (args: ReadonlyArray<string>): unknown =>
  (
    JSON.parse(
      NodeChildProcess.execFileSync(
        "/usr/bin/busctl",
        ["--user", "--auto-start=no", "--timeout=1s", "--json=short", ...args],
        { encoding: "utf8", timeout: 1500, stdio: ["ignore", "pipe", "ignore"] },
      ),
    ) as { data: unknown }
  ).data;

const WATCHER = [
  "org.kde.StatusNotifierWatcher",
  "/StatusNotifierWatcher",
  "org.kde.StatusNotifierWatcher",
] as const;

/** Whether a StatusNotifier host shows an item that belongs to this process. */
const registeredTray = (): boolean => {
  if (tray === null || tray.isDestroyed()) return false;
  try {
    if (busJson(["get-property", ...WATCHER, "IsStatusNotifierHostRegistered"]) !== true) {
      return false;
    }
    const items = busJson(["get-property", ...WATCHER, "RegisteredStatusNotifierItems"]);
    if (!Array.isArray(items)) return false;
    return items.some((item: unknown) => {
      if (typeof item !== "string") return false;
      const service = item.split("/")[0] ?? "";
      try {
        const pid = busJson([
          "call",
          "org.freedesktop.DBus",
          "/org/freedesktop/DBus",
          "org.freedesktop.DBus",
          "GetConnectionUnixProcessID",
          "s",
          service,
        ]);
        return Array.isArray(pid) && pid[0] === process.pid;
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
};

/** An explicit activation before the first paint overrides --hidden. */
export const requestShow = () => {
  startHidden = false;
};

const show = () => {
  requestShow();
  if (mainWindow === null || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
};

export const install = () => {
  if (installed) return;
  installed = true;
  startHidden = process.argv.includes("--hidden");
  app.on("before-quit", () => {
    quitting = true;
  });
  app.on("will-quit", () => {
    if (tray !== null && !tray.isDestroyed()) tray.destroy();
  });
  app
    .whenReady()
    .then(() => {
      try {
        const icon = nativeImage.createFromPath(
          NodePath.join(app.getAppPath(), "apps/desktop/prod-resources/icon.png"),
        );
        if (icon.isEmpty()) throw new Error("T3 Code tray icon is empty");
        tray = new Tray(icon.resize({ width: 32, height: 32 }));
        tray.setToolTip("T3 Code");
        tray.setContextMenu(
          Menu.buildFromTemplate([
            { label: "显示 T3 Code", click: show },
            {
              label: "隐藏到托盘",
              // This menu is on screen, so the tray is visible; no registration check needed.
              click: () => {
                if (mainWindow !== null && !mainWindow.isDestroyed()) mainWindow.hide();
              },
            },
            { type: "separator" },
            { label: "退出 T3 Code", click: () => app.quit() },
          ]),
        );
        tray.on("click", show);
        tray.on("double-click", show);
        console.info("[t3code-tray] Native tray created. Close hides only while registered.");
      } catch (error) {
        console.error(
          "[t3code-tray] Tray unavailable; preserving normal close behavior:",
          error instanceof Error ? error.message : error,
        );
      }
    })
    .catch((error: unknown) =>
      console.error("[t3code-tray]", error instanceof Error ? error.message : error),
    );
};

export const setMainWindow = (window: BrowserWindow) => {
  mainWindow = window;
};

/** True once, for the first reveal of a `--hidden` start: the window stays hidden. */
export const consumeHiddenStart = (window: BrowserWindow, maximize: boolean): boolean => {
  if (!startHidden || hiddenStartConsumed) return false;
  hiddenStartConsumed = true;
  // Without a visible tray there would be no way back to a hidden window.
  if (!registeredTray()) {
    console.info("[t3code-tray] No visible tray; showing the window despite --hidden.");
    return false;
  }
  if (maximize) {
    maximizeOnShow = window;
    window.once("show", () => {
      maximizeOnShow = null;
      if (!window.isDestroyed()) window.maximize();
    });
  }
  console.info("[t3code-tray] Started hidden in tray.");
  return true;
};

/** Hides the main window instead of closing it while the tray icon is visible. */
export const handleClose = (window: BrowserWindow, event: Event) => {
  if (!installed || quitting || window !== mainWindow || !registeredTray()) {
    return;
  }
  event.preventDefault();
  window.hide();
};
