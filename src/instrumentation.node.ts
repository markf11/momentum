import { backgroundReplansEnabled } from "@/lib/background-replan";
import { startBackgroundReplansRuntime } from "@/lib/background-replan-runtime";

/** Starts Node-only background work for the server process. */
export function registerNodeInstrumentation() {
  if (!backgroundReplansEnabled()) return;
  startBackgroundReplansRuntime();
}
