import { NextRequest } from "next/server";

/** Returns true when the deployment explicitly trusts reverse-proxy headers. */
export function trustProxyHeaders(): boolean {
  return ["1", "true", "yes"].includes(
    (process.env.TRUST_PROXY_HEADERS ?? "").toLowerCase()
  );
}

/**
 * Returns the client IP supplied by trusted reverse-proxy headers, or null when
 * proxy headers are not trusted. A directly exposed client can forge these
 * headers, so they must only be trusted when the proxy overwrites them.
 */
export function clientIpFromProxyHeaders(request: NextRequest): string | null {
  if (!trustProxyHeaders()) return null;
  const forwardedFor = request.headers.get("x-forwarded-for");
  const firstForwarded = forwardedFor?.split(",")[0]?.trim();
  if (firstForwarded) return firstForwarded;
  return request.headers.get("x-real-ip")?.trim() || null;
}
