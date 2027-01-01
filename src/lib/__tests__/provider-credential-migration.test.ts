import type { PrismaClient } from "@prisma/client";

import {
  migratePlaintextProviderCredentials,
  providerCredentialMigrationEnabled,
} from "@/lib/provider-credential-migration";

interface FakeClient {
  connectedAccountUpdate: jest.Mock;
  taskProviderUpdate: jest.Mock;
  client: PrismaClient;
}

function createFakeClient({
  connectedAccounts = [],
  taskProviders = [],
}: {
  connectedAccounts?: unknown[];
  taskProviders?: unknown[];
}): FakeClient {
  const connectedAccountUpdate = jest.fn().mockResolvedValue({});
  const taskProviderUpdate = jest.fn().mockResolvedValue({});
  const queryRaw = jest.fn((strings: TemplateStringsArray) => {
    const sql = strings.join(" ");
    if (sql.includes('"ConnectedAccount"'))
      return Promise.resolve(connectedAccounts);
    if (sql.includes('"TaskProvider"')) return Promise.resolve(taskProviders);
    return Promise.resolve([]);
  });

  return {
    connectedAccountUpdate,
    taskProviderUpdate,
    client: {
      $queryRaw: queryRaw,
      connectedAccount: { update: connectedAccountUpdate },
      taskProvider: { update: taskProviderUpdate },
    } as unknown as PrismaClient,
  };
}

describe("migratePlaintextProviderCredentials", () => {
  it("rewrites plaintext ConnectedAccount credentials and leaves encrypted values alone", async () => {
    const fake = createFakeClient({
      connectedAccounts: [
        {
          id: "plain",
          accessToken: "plain-access",
          refreshToken: "plain-refresh",
        },
        {
          id: "mixed",
          accessToken: "enc:v1.iv.tag.ciphertext",
          refreshToken: "plain-refresh",
        },
        {
          id: "encrypted",
          accessToken: "enc:v1.iv.tag.ciphertext",
          refreshToken: "enc:v1.iv.tag.ciphertext",
        },
      ],
    });

    const result = await migratePlaintextProviderCredentials(fake.client);

    expect(result).toEqual({
      connectedAccountsScanned: 3,
      connectedAccountsEncrypted: 2,
      taskProvidersScanned: 0,
      taskProvidersEncrypted: 0,
    });
    expect(fake.connectedAccountUpdate).toHaveBeenNthCalledWith(1, {
      where: { id: "plain" },
      data: { accessToken: "plain-access", refreshToken: "plain-refresh" },
    });
    expect(fake.connectedAccountUpdate).toHaveBeenNthCalledWith(2, {
      where: { id: "mixed" },
      data: { refreshToken: "plain-refresh" },
    });
    expect(fake.connectedAccountUpdate).toHaveBeenCalledTimes(2);
  });

  it("rewrites nullable plaintext TaskProvider credentials", async () => {
    const fake = createFakeClient({
      taskProviders: [
        { id: "task", accessToken: "plain-access", refreshToken: null },
      ],
    });

    const result = await migratePlaintextProviderCredentials(fake.client);

    expect(result.taskProvidersEncrypted).toBe(1);
    expect(fake.taskProviderUpdate).toHaveBeenCalledWith({
      where: { id: "task" },
      data: { accessToken: "plain-access" },
    });
  });
});

describe("providerCredentialMigrationEnabled", () => {
  it("runs in normal server processes but not build or test processes", () => {
    expect(providerCredentialMigrationEnabled({ NODE_ENV: "production" })).toBe(
      true
    );
    expect(
      providerCredentialMigrationEnabled({
        NEXT_PHASE: "phase-production-build",
      })
    ).toBe(false);
    expect(providerCredentialMigrationEnabled({ JEST_WORKER_ID: "1" })).toBe(
      false
    );
    expect(providerCredentialMigrationEnabled({ NODE_ENV: "test" })).toBe(
      false
    );
  });
});
