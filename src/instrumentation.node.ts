import { backgroundReplansEnabled } from "@/lib/background-replan";
import { startBackgroundReplansRuntime } from "@/lib/background-replan-runtime";
import { startProviderCredentialMigrationRuntime } from "@/lib/provider-credential-migration-runtime";

/** Starts Node-only background work for the server process. */
export function registerNodeInstrumentation() {
  startProviderCredentialMigrationRuntime();
  if (backgroundReplansEnabled()) {
    startBackgroundReplansRuntime();
  }
}
