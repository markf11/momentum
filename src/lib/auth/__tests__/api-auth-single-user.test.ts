import { NextRequest } from "next/server";

import { getToken } from "next-auth/jwt";

import { authenticateRequest, requireAdmin } from "@/lib/auth/api-auth";
import { getSingleUser } from "@/lib/auth/single-user";

jest.mock("@/lib/auth/single-user", () => ({
  getSingleUser: jest.fn(),
}));

jest.mock("next-auth/jwt", () => ({
  getToken: jest.fn(),
}));

const mockGetSingleUser = jest.mocked(getSingleUser);
const mockGetToken = jest.mocked(getToken);

jest.mock("@/lib/logger", () => ({
  logger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

function request() {
  return new NextRequest("http://localhost/api/tasks");
}

describe("API auth in single-user mode", () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  it("returns the local user without requiring a NextAuth token", async () => {
    mockGetSingleUser.mockResolvedValue({
      id: "local-user-1",
      name: "Local User",
      email: "single-user@localhost",
      emailVerified: null,
      image: null,
      role: "admin",
    });

    await expect(
      authenticateRequest(request(), "ApiAuthTest")
    ).resolves.toEqual({ userId: "local-user-1" });
    expect(mockGetToken).not.toHaveBeenCalled();
  });

  it("allows admin APIs for the passwordless local user", async () => {
    mockGetSingleUser.mockResolvedValue({
      id: "local-user-1",
      name: "Local User",
      email: "single-user@localhost",
      emailVerified: null,
      image: null,
      role: "admin",
    });

    await expect(requireAdmin(request())).resolves.toBeNull();
    expect(mockGetToken).not.toHaveBeenCalled();
  });

  it("still rejects unauthenticated requests when single-user mode is disabled", async () => {
    mockGetSingleUser.mockResolvedValue(null);
    mockGetToken.mockResolvedValue(null);

    const auth = await authenticateRequest(request(), "ApiAuthTest");

    expect("response" in auth && auth.response?.status).toBe(401);
  });
});
