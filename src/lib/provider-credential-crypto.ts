import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from "crypto";

const ENCRYPTED_PREFIX = "enc:v1";
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;

let cachedKeyMaterial: string | undefined;
let cachedKey: Buffer | undefined;

/**
 * Returns whether a stored provider credential already uses Momentum's
 * encrypted-at-rest format.
 */
export function isEncryptedProviderSecret(value: unknown): value is string {
  return typeof value === "string" && value.startsWith(`${ENCRYPTED_PREFIX}.`);
}

function encryptionKey(): Buffer {
  const keyMaterial =
    process.env.MOMENTUM_CREDENTIALS_KEY?.trim() || process.env.NEXTAUTH_SECRET;

  if (!keyMaterial) {
    throw new Error(
      "Provider credential encryption requires MOMENTUM_CREDENTIALS_KEY or NEXTAUTH_SECRET"
    );
  }

  if (cachedKey && cachedKeyMaterial === keyMaterial) {
    return cachedKey;
  }

  // Derive a purpose-specific key so the session secret is not used directly
  // for credential encryption. Operators can instead supply independent key
  // material through MOMENTUM_CREDENTIALS_KEY.
  cachedKey = Buffer.from(
    hkdfSync(
      "sha256",
      keyMaterial,
      "momentum-provider-credentials",
      "aes-256-gcm:v1",
      32
    )
  );
  cachedKeyMaterial = keyMaterial;
  return cachedKey;
}

/**
 * Encrypts a provider token or password for storage. Plaintext legacy values
 * are encrypted; values already in Momentum's encrypted format are returned
 * unchanged so writes can safely be retried or pass through multiple layers.
 */
export function encryptProviderSecret(value: string): string;
export function encryptProviderSecret(
  value: string | null | undefined
): string | null | undefined;
export function encryptProviderSecret(
  value: string | null | undefined
): string | null | undefined {
  if (value === null || value === undefined) return value;
  if (isEncryptedProviderSecret(value)) return value;

  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return [
    ENCRYPTED_PREFIX,
    iv.toString("base64url"),
    authTag.toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
}

/**
 * Decrypts a stored provider credential. Values without the encrypted prefix
 * are treated as legacy plaintext so existing installations keep working while
 * the startup migration encrypts their rows.
 */
export function decryptProviderSecret(value: string): string;
export function decryptProviderSecret(
  value: string | null | undefined
): string | null | undefined;
export function decryptProviderSecret(
  value: string | null | undefined
): string | null | undefined {
  if (value === null || value === undefined) return value;
  if (!isEncryptedProviderSecret(value)) return value;

  try {
    const [, ivText, authTagText, ciphertextText] = value.split(".");
    const iv = Buffer.from(ivText, "base64url");
    const authTag = Buffer.from(authTagText, "base64url");
    const ciphertext = Buffer.from(ciphertextText, "base64url");

    if (iv.length !== IV_BYTES || authTag.length !== AUTH_TAG_BYTES) {
      throw new Error("Invalid encrypted credential format");
    }

    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), iv);
    decipher.setAuthTag(authTag);
    return Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new Error("Failed to decrypt stored provider credential");
  }
}

function encryptCredentialValue(value: unknown): unknown {
  if (typeof value === "string") {
    return encryptProviderSecret(value);
  }

  if (
    value &&
    typeof value === "object" &&
    "set" in value &&
    typeof (value as { set?: unknown }).set === "string"
  ) {
    return {
      ...(value as Record<string, unknown>),
      set: encryptProviderSecret((value as { set: string }).set),
    };
  }

  return value;
}

/**
 * Encrypts the direct credential fields in a Prisma create/update payload.
 * Scalar and `{ set: value }` update forms are supported; unrelated fields and
 * null values are left unchanged.
 */
export function encryptCredentialData<T>(data: T): T {
  if (Array.isArray(data)) {
    return data.map((entry) => encryptCredentialData(entry)) as T;
  }

  if (!data || typeof data !== "object") return data;

  const encrypted: Record<string, unknown> = {
    ...(data as Record<string, unknown>),
  };
  for (const field of ["accessToken", "refreshToken"] as const) {
    if (field in encrypted) {
      encrypted[field] = encryptCredentialValue(encrypted[field]);
    }
  }
  return encrypted as T;
}
