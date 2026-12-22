import type { User } from "@prisma/client";

import { getSingleUser, getSingleUserSession } from "@/lib/auth/single-user";
import { prisma } from "@/lib/prisma";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      upsert: jest.fn(),
    },
  },
}));

const mockUserFindFirst = jest.mocked(prisma.user.findFirst);
const mockUserFindUnique = jest.mocked(prisma.user.findUnique);
const mockUserUpsert = jest.mocked(prisma.user.upsert);

jest.mock("@/lib/logger", () => ({
  logger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

function user(overrides: Partial<User>): User {
  return {
    id: "user-1",
    name: "Local User",
    email: "single-user@localhost",
    emailVerified: null,
    image: null,
    role: "admin",
    ...overrides,
  } as User;
}

describe("single-user mode", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.resetAllMocks();
    process.env = { ...originalEnv };
    process.env.MOMENTUM_SINGLE_USER = "true";
    delete process.env.MOMENTUM_SINGLE_USER_EMAIL;
    delete process.env.NEXT_PUBLIC_ENABLE_SAAS_FEATURES;
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it("is disabled unless explicitly enabled", async () => {
    process.env.MOMENTUM_SINGLE_USER = "false";

    await expect(getSingleUser()).resolves.toBeNull();
    expect(mockUserFindFirst).not.toHaveBeenCalled();
    expect(mockUserUpsert).not.toHaveBeenCalled();
  });

  it("stays disabled in multi-tenant SAAS mode", async () => {
    process.env.NEXT_PUBLIC_ENABLE_SAAS_FEATURES = "true";

    await expect(getSingleUser()).resolves.toBeNull();
    expect(mockUserFindFirst).not.toHaveBeenCalled();
  });

  it("uses the configured email as the authoritative local user", async () => {
    process.env.MOMENTUM_SINGLE_USER_EMAIL = "owner@example.com";
    const configuredUser = user({ email: "owner@example.com" });
    mockUserUpsert.mockResolvedValue(configuredUser);

    await expect(getSingleUser()).resolves.toEqual(configuredUser);
    expect(mockUserUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { email: "owner@example.com" },
      })
    );
    expect(mockUserFindUnique).toHaveBeenCalledWith({
      where: { email: "owner@example.com" },
    });
    expect(mockUserFindFirst).not.toHaveBeenCalled();
  });

  it("does not rewrite an existing configured user on every request", async () => {
    process.env.MOMENTUM_SINGLE_USER_EMAIL = "owner@example.com";
    const configuredUser = user({ email: "owner@example.com" });
    mockUserFindUnique.mockResolvedValue(configuredUser);

    await expect(getSingleUser()).resolves.toEqual(configuredUser);
    expect(mockUserUpsert).not.toHaveBeenCalled();
  });

  it("reuses the first existing admin before creating a user", async () => {
    const admin = user({ id: "admin-1", email: "admin@example.com" });
    mockUserFindFirst.mockResolvedValue(admin);

    await expect(getSingleUser()).resolves.toEqual(admin);
    expect(mockUserUpsert).not.toHaveBeenCalled();
  });

  it("falls back to the first existing user when no admin exists", async () => {
    const existingUser = user({
      id: "member-1",
      role: "user",
      email: "member@example.com",
    });
    mockUserFindFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(existingUser);

    await expect(getSingleUser()).resolves.toEqual(existingUser);
    expect(mockUserUpsert).not.toHaveBeenCalled();
  });

  it("creates the default local admin when the database is empty", async () => {
    const createdUser = user({ id: "created-1" });
    mockUserFindFirst.mockResolvedValue(null);
    mockUserUpsert.mockResolvedValue(createdUser);

    await expect(getSingleUser()).resolves.toEqual(createdUser);
    expect(mockUserUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { email: "single-user@localhost" },
        create: expect.objectContaining({ role: "admin" }),
      })
    );
  });

  it("builds a synthetic admin session for the client", async () => {
    const existingUser = user({ id: "admin-1", role: "user" });
    mockUserFindFirst.mockResolvedValue(existingUser);

    const session = await getSingleUserSession();

    expect(session).toEqual(
      expect.objectContaining({
        provider: "single-user",
        singleUser: true,
        user: expect.objectContaining({
          id: "admin-1",
          role: "admin",
        }),
      })
    );
    expect(Date.parse(session?.expires || "")).toBeGreaterThan(Date.now());
  });
});
