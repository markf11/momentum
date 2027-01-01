import { authenticateRequest } from "@/lib/auth/api-auth";
import { prisma } from "@/lib/prisma";

jest.mock("@/lib/auth/api-auth", () => ({ authenticateRequest: jest.fn() }));
jest.mock("@/lib/prisma", () => ({
  prisma: {
    taskProvider: {
      findMany: jest.fn(),
      create: jest.fn(),
    },
    connectedAccount: {
      findUnique: jest.fn(),
    },
  },
}));

const mockAuthenticateRequest = jest.mocked(authenticateRequest);
const mockFindMany = jest.mocked(prisma.taskProvider.findMany);

beforeEach(() => {
  jest.clearAllMocks();
  mockAuthenticateRequest.mockResolvedValue({ userId: "user-1" } as never);
});

describe("task provider routes", () => {
  it("does not expose stored credential fields when listing providers", async () => {
    mockFindMany.mockResolvedValue([
      {
        id: "provider-1",
        userId: "user-1",
        type: "CALDAV",
        name: "CalDAV",
        accessToken: "decrypted-access-token",
        refreshToken: "decrypted-refresh-token",
      },
    ] as never);
    const { GET } = await import("../route");

    const response = await GET({
      url: "http://localhost/api/task-sync/providers",
    } as never);
    if (!response) throw new Error("expected a route response");
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body[0].id).toBe("provider-1");
    expect(body[0]).not.toHaveProperty("accessToken");
    expect(body[0]).not.toHaveProperty("refreshToken");
  });
});
