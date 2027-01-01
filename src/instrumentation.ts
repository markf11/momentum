/**
 * Next.js instrumentation hook: runs once when a server process starts.
 * Starts Momentum's provider-credential migration and in-process background
 * re-plans (D15) on the Node.js runtime only, never during `next build` or
 * jest. `MOMENTUM_DISABLE_BACKGROUND=1` disables only the recurring re-plans.
 */
export function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // Next.js documents runtime-specific requires here; a dynamic import still
    // bundles Node-only dependencies into the edge instrumentation compile.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("./instrumentation.node").registerNodeInstrumentation();
  }
}
