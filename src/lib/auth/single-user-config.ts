/**
 * Returns true only for explicitly opted-in open-source single-user installs.
 * SAAS remains multi-tenant even if the variable is accidentally set.
 */
export function isSingleUserModeEnabled(): boolean {
  return (
    process.env.MOMENTUM_SINGLE_USER === "true" &&
    process.env.NEXT_PUBLIC_ENABLE_SAAS_FEATURES !== "true"
  );
}
