import { getClientSettings } from "../hooks/useSettings";
import type { NewThreadHandler } from "../hooks/useHandleNewThread";
import { type ChatThreadActionContext, startNewThreadFromContext } from "./chatThreadActions";

/**
 * Opens a thread whose first message chooses the project, in place of the project picker. With
 * the setting off, or no project to start from, `openPicker` asks as before.
 */
export async function startAutoProjectThread(
  context: Omit<ChatThreadActionContext, "handleNewThread"> & {
    readonly handleNewThread: NewThreadHandler;
  },
  openPicker: () => void,
): Promise<void> {
  const started =
    getClientSettings().autoProjectEnabled &&
    (await startNewThreadFromContext({
      ...context,
      handleNewThread: (projectRef) => context.handleNewThread(projectRef, { autoProject: true }),
    }));
  if (!started) openPicker();
}
