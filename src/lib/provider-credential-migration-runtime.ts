import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import {
  migratePlaintextProviderCredentials,
  providerCredentialMigrationEnabled,
} from "@/lib/provider-credential-migration";

const LOG_SOURCE = "ProviderCredentialMigration";

let started = false;

/**
 * Starts the one-pass plaintext credential migration once per server process.
 * The migration is intentionally small and idempotent; failures are logged and
 * retried on the next server start rather than blocking application startup.
 */
export function startProviderCredentialMigrationRuntime(): boolean {
  if (started || !providerCredentialMigrationEnabled()) return false;
  started = true;

  void migratePlaintextProviderCredentials(prisma)
    .then((result) => {
      void logger.info(
        "Provider credential encryption migration completed",
        { ...result },
        LOG_SOURCE
      );
    })
    .catch((error) => {
      void logger.error(
        "Provider credential encryption migration failed",
        { error: error instanceof Error ? error.message : "Unknown error" },
        LOG_SOURCE
      );
    });

  return true;
}
