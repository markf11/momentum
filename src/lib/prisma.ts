import { PrismaClient } from "@prisma/client";

import {
  decryptProviderSecret,
  encryptCredentialData,
} from "@/lib/provider-credential-crypto";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

const CREDENTIAL_WRITE_OPERATIONS = new Set([
  "create",
  "createMany",
  "createManyAndReturn",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "upsert",
]);

function encryptCredentialMutationArgs<T>(operation: string, args: T): T {
  if (
    !CREDENTIAL_WRITE_OPERATIONS.has(operation) ||
    !args ||
    typeof args !== "object"
  ) {
    return args;
  }

  const mutation = { ...(args as Record<string, unknown>) };
  if ("data" in mutation) {
    mutation.data = encryptCredentialData(mutation.data);
  }
  if (operation === "upsert") {
    if ("create" in mutation) {
      mutation.create = encryptCredentialData(mutation.create);
    }
    if ("update" in mutation) {
      mutation.update = encryptCredentialData(mutation.update);
    }
  }
  return mutation as T;
}

async function encryptingCredentialQuery({
  operation,
  args,
  query,
}: {
  operation: string;
  args: unknown;
  query: (args: unknown) => Promise<unknown> | unknown;
}) {
  return query(encryptCredentialMutationArgs(operation, args));
}

function createPrismaClient() {
  const client = new PrismaClient({
    log: ["error"],
  }).$extends({
    query: {
      connectedAccount: {
        $allOperations: encryptingCredentialQuery,
      },
      taskProvider: {
        $allOperations: encryptingCredentialQuery,
      },
    },
    result: {
      connectedAccount: {
        accessToken: {
          needs: { accessToken: true },
          compute(data) {
            return decryptProviderSecret(data.accessToken);
          },
        },
        refreshToken: {
          needs: { refreshToken: true },
          compute(data) {
            return decryptProviderSecret(data.refreshToken);
          },
        },
      },
      taskProvider: {
        accessToken: {
          needs: { accessToken: true },
          compute(data) {
            return decryptProviderSecret(data.accessToken);
          },
        },
        refreshToken: {
          needs: { refreshToken: true },
          compute(data) {
            return decryptProviderSecret(data.refreshToken);
          },
        },
      },
    },
  });

  // Ensure connection is properly closed before process exits
  process.on("beforeExit", async () => {
    await client.$disconnect();
    console.log("[PrismaClient] Disconnected Prisma client before exit");
  });

  return client as unknown as PrismaClient;
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
