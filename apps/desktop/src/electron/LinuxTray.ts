// oxlint-disable effecttsgo/global-console -- `--hidden` is read before the Effect runtime starts.
/**
 * `--hidden` starts T3 on Linux with the main window in upstream's tray
 * (Settings → Labs → Keep running in tray). Without a visible tray the window
 * shows as usual, because there would be no way back to it.
 */
import type { BrowserWindow } from "electron";

// Set by install(), which main.ts calls only on Linux.
let startHidden = false;
let hiddenStartConsumed = false;
let maximizeOnShow: BrowserWindow | null = null;

/** A hidden window reports normal bounds until its first show restores maximization. */
export const awaitingMaximize = (window: BrowserWindow) =>
  (startHidden && !hiddenStartConsumed) || window === maximizeOnShow;

/** An explicit activation before the first paint overrides --hidden. */
export const requestShow = () => {
  startHidden = false;
};

export const install = () => {
  startHidden = process.argv.includes("--hidden");
};

/** Whether the first reveal still has to decide about `--hidden`. */
export const hiddenStartPending = () => startHidden && !hiddenStartConsumed;

/** True once, for the first reveal of a `--hidden` start: the window stays hidden. */
export const consumeHiddenStart = (
  window: BrowserWindow,
  maximize: boolean,
  trayVisible: boolean,
): boolean => {
  if (!startHidden || hiddenStartConsumed) return false;
  hiddenStartConsumed = true;
  if (!trayVisible) {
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
