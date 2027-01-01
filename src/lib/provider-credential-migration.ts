import type { PrismaClient } from "@prisma/client";

import { isEncryptedProviderSecret } from "@/lib/provider-credential-crypto";

interface CredentialRow {
  id: string;
  accessToken: string | null;
  refreshToken: string | null;
}

export interface ProviderCredentialMigrationResult {
  connectedAccountsScanned: number;
  connectedAccountsEncrypted: number;
  taskProvidersScanned: number;
  taskProvidersEncrypted: number;
}

function isPlaintext(value: string | null): value is string {
  return typeof value === "string" && !isEncryptedProviderSecret(value);
}

async function migrateCredentialRows(
  client: PrismaClient,
  table: "ConnectedAccount" | "TaskProvider"
): Promise<{ scanned: number; encrypted: number }> {
  const rows =
    table === "ConnectedAccount"
      ? await client.$queryRaw<CredentialRow[]>`
          SELECT id, "accessToken", "refreshToken" FROM "ConnectedAccount"
        `
      : await client.$queryRaw<CredentialRow[]>`
          SELECT id, "accessToken", "refreshToken" FROM "TaskProvider"
        `;

  let encrypted = 0;
  for (const row of rows) {
    const data: { accessToken?: string; refreshToken?: string } = {};
    if (isPlaintext(row.accessToken)) {
      data.accessToken = row.accessToken;
    }
    if (row.refreshToken !== null && isPlaintext(row.refreshToken)) {
      data.refreshToken = row.refreshToken;
    }
    if (Object.keys(data).length === 0) continue;

    // The Prisma client query extension encrypts these plaintext values before
    // writing them. Values already carrying the encrypted prefix are left alone.
    if (table === "ConnectedAccount") {
      await client.connectedAccount.update({ where: { id: row.id }, data });
    } else {
      await client.taskProvider.update({ where: { id: row.id }, data });
    }
    encrypted += 1;
  }

  return { scanned: rows.length, encrypted };
}

/**
 * Encrypts legacy plaintext provider tokens and CalDAV passwords in-place.
 * Reads use raw SQL so the transparent decryption extension cannot hide whether
 * a row is still plaintext at rest. The update path goes through Prisma, whose
 * credential query extension performs the actual encryption.
 */
export async function migratePlaintextProviderCredentials(
  client: PrismaClient
): Promise<ProviderCredentialMigrationResult> {
  const connectedAccounts = await migrateCredentialRows(
    client,
    "ConnectedAccount"
  );
  const taskProviders = await migrateCredentialRows(client, "TaskProvider");

  return {
    connectedAccountsScanned: connectedAccounts.scanned,
    connectedAccountsEncrypted: connectedAccounts.encrypted,
    taskProvidersScanned: taskProviders.scanned,
    taskProvidersEncrypted: taskProviders.encrypted,
  };
}

type Env = Record<string, string | undefined>;

/** Never during `next build` or jest. */
export function providerCredentialMigrationEnabled(
  env: Env = process.env
): boolean {
  if (env.NEXT_PHASE === "phase-production-build") return false;
  if (env.JEST_WORKER_ID !== undefined || env.NODE_ENV === "test") return false;
  return true;
}
