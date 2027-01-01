import { providerErrorLogMetadata } from "@/lib/provider-error-log";

describe("providerErrorLogMetadata", () => {
  it("omits nested provider request and credential material", () => {
    const metadata = providerErrorLogMetadata({
      response: { status: 401, statusText: "Unauthorized" },
      config: {
        headers: { Authorization: "Bearer secret-access-token" },
        data: "client_secret=secret",
      },
      message: "Request failed with bearer secret-access-token",
    });

    expect(metadata).toEqual({ status: 401, code: "Unauthorized" });
    expect(JSON.stringify(metadata)).not.toContain("secret-access-token");
    expect(JSON.stringify(metadata)).not.toContain("client_secret");
  });

  it("keeps the error type without retaining the message", () => {
    const metadata = providerErrorLogMetadata(
      new Error("token secret-access-token expired")
    );

    expect(metadata).toEqual({ errorName: "Error" });
    expect(JSON.stringify(metadata)).not.toContain("secret-access-token");
  });

  it("supports direct status and string error codes", () => {
    expect(
      providerErrorLogMetadata({ status: 429, code: "rateLimited" })
    ).toEqual({
      status: 429,
      code: "rateLimited",
    });
  });

  it("returns empty metadata for non-object values", () => {
    expect(providerErrorLogMetadata("failure")).toEqual({});
    expect(providerErrorLogMetadata(null)).toEqual({});
  });
});
