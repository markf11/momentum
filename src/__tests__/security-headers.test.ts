interface HeaderEntry {
  key: string;
  value: string;
}

interface NextConfigLike {
  poweredByHeader: boolean;
  headers: () => Promise<{ source: string; headers: HeaderEntry[] }[]>;
}

const originalEnv = { ...process.env };

async function loadHeaders({
  nodeEnv,
}: {
  nodeEnv: "development" | "production" | "test";
}): Promise<HeaderEntry[]> {
  jest.resetModules();
  process.env = { ...originalEnv, NODE_ENV: nodeEnv };
  // next.config.js is evaluated by Node rather than imported through the TS
  // build, so the test must load it the same way.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const config = require("../../next.config.js") as NextConfigLike;
  const routes = await config.headers();
  process.env = { ...originalEnv };
  return routes[0].headers;
}

afterAll(() => {
  process.env = originalEnv;
});

describe("security headers", () => {
  it("does not advertise the framework in a Powered-By header", () => {
    jest.resetModules();
    process.env = { ...originalEnv, NODE_ENV: "production" };
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const config = require("../../next.config.js") as NextConfigLike;
    process.env = { ...originalEnv };
    expect(config.poweredByHeader).toBe(false);
  });

  it("always includes baseline browser hardening headers", async () => {
    const headers = await loadHeaders({ nodeEnv: "development" });
    const byKey = new Map(headers.map((header) => [header.key, header.value]));

    expect(byKey.get("X-Content-Type-Options")).toBe("nosniff");
    expect(byKey.get("X-Frame-Options")).toBe("DENY");
    expect(byKey.get("Referrer-Policy")).toBe(
      "strict-origin-when-cross-origin"
    );
    expect(byKey.get("Permissions-Policy")).toContain("camera=()");
  });

  it("omits CSP outside production but emits a restrictive production CSP", async () => {
    const development = await loadHeaders({ nodeEnv: "development" });
    expect(
      development.some((header) => header.key === "Content-Security-Policy")
    ).toBe(false);

    const production = await loadHeaders({ nodeEnv: "production" });
    const csp = production.find(
      (header) => header.key === "Content-Security-Policy"
    )?.value;
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("https://challenges.cloudflare.com");
  });

  it("leaves HSTS to the HTTPS-terminating proxy", async () => {
    const production = await loadHeaders({ nodeEnv: "production" });
    expect(
      production.some((header) => header.key === "Strict-Transport-Security")
    ).toBe(false);
  });
});
