import { LogMetadata } from "@/lib/logger/types";

const asRecord = (value: unknown): Record<string, unknown> | null => {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : null;
};

const scalar = (value: unknown): string | number | null => {
  if (typeof value === "string" || typeof value === "number") return value;
  return null;
};

/**
 * Builds metadata that is safe to write for third-party provider failures.
 * HTTP client errors often contain request config, authorization headers,
 * OAuth client secrets, tokens, or response bodies, so only coarse type/status
 * fields are retained; provider messages and nested objects are deliberately
 * omitted.
 */
export function providerErrorLogMetadata(error: unknown): LogMetadata {
  const metadata: LogMetadata = {};
  const record = asRecord(error);
  if (!record) return metadata;

  if (error instanceof Error) {
    metadata.errorName = error.name;
  }

  const response = asRecord(record.response);
  const status = scalar(response?.status) ?? scalar(record.status);
  if (status !== null) metadata.status = status;

  const code = scalar(record.code) ?? scalar(response?.statusText);
  if (code !== null) metadata.code = code;

  return metadata;
}
