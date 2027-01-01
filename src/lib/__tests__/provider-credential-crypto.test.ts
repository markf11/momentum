import {
  decryptProviderSecret,
  encryptCredentialData,
  encryptProviderSecret,
  isEncryptedProviderSecret,
} from "@/lib/provider-credential-crypto";

const originalEnv = { ...process.env };

beforeEach(() => {
  process.env.MOMENTUM_CREDENTIALS_KEY = "unit-test-credential-key-material";
  delete process.env.NEXTAUTH_SECRET;
});

afterAll(() => {
  process.env = originalEnv;
});

describe("provider credential crypto", () => {
  it("round-trips tokens with authenticated encryption", () => {
    const encrypted = encryptProviderSecret("provider-access-token");

    expect(isEncryptedProviderSecret(encrypted)).toBe(true);
    expect(encrypted).not.toContain("provider-access-token");
    expect(decryptProviderSecret(encrypted)).toBe("provider-access-token");
  });

  it("uses a random nonce for each encryption and is idempotent", () => {
    const first = encryptProviderSecret("same-token");
    const second = encryptProviderSecret("same-token");

    expect(first).not.toBe(second);
    expect(encryptProviderSecret(first)).toBe(first);
  });

  it("passes legacy plaintext through decryption for migration compatibility", () => {
    expect(decryptProviderSecret("legacy-plaintext-token")).toBe(
      "legacy-plaintext-token"
    );
    expect(decryptProviderSecret(null)).toBeNull();
    expect(encryptProviderSecret(null)).toBeNull();
  });

  it("rejects tampered ciphertext without exposing the credential", () => {
    const encrypted = encryptProviderSecret("secret-token");
    const parts = encrypted.split(".");
    parts[3] = `${parts[3].slice(0, -2)}AA`;

    expect(() => decryptProviderSecret(parts.join("."))).toThrow(
      "Failed to decrypt stored provider credential"
    );
  });

  it("can derive its key from NEXTAUTH_SECRET when no dedicated key is set", () => {
    delete process.env.MOMENTUM_CREDENTIALS_KEY;
    process.env.NEXTAUTH_SECRET = "unit-test-nextauth-secret";

    const encrypted = encryptProviderSecret("fallback-token");
    expect(decryptProviderSecret(encrypted)).toBe("fallback-token");
  });

  it("fails closed when no key material is configured", () => {
    delete process.env.MOMENTUM_CREDENTIALS_KEY;
    delete process.env.NEXTAUTH_SECRET;

    expect(() => encryptProviderSecret("token")).toThrow(
      "Provider credential encryption requires"
    );
  });
});

describe("encryptCredentialData", () => {
  it("encrypts direct scalar credential fields only", () => {
    const encrypted = encryptCredentialData({
      accessToken: "access",
      refreshToken: "refresh",
      email: "person@example.com",
    });

    expect(decryptProviderSecret(encrypted.accessToken)).toBe("access");
    expect(decryptProviderSecret(encrypted.refreshToken)).toBe("refresh");
    expect(encrypted.email).toBe("person@example.com");
  });

  it("supports update set objects, arrays, nulls, and already encrypted values", () => {
    const alreadyEncrypted = encryptProviderSecret("already");
    const encrypted = encryptCredentialData([
      { refreshToken: { set: "new-refresh" }, accessToken: null },
      { accessToken: alreadyEncrypted },
    ]);

    const firstRefresh = encrypted[0] as {
      refreshToken: { set: string };
      accessToken: null;
    };
    expect(decryptProviderSecret(firstRefresh.refreshToken.set)).toBe(
      "new-refresh"
    );
    expect(encrypted[0].accessToken).toBeNull();
    expect(encrypted[1].accessToken).toBe(alreadyEncrypted);
  });
});
