import type { PluginContext } from "@paperclipai/plugin-sdk";
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The host's JSON-RPC code for a call outside the plugin's invocation scope (`PLUGIN_RPC_ERROR_CODES.INVOCATION_SCOPE_DENIED`). */

/** The host's JSON-RPC code for a call outside the plugin's invocation scope (`PLUGIN_RPC_ERROR_CODES.INVOCATION_SCOPE_DENIED`). */
const INVOCATION_SCOPE_DENIED = -32005;

/**
 * True when the host refused a call because it was made outside a host invocation (a session event
 * callback, a job) for a company without a plugin configuration row. That is a plugin-side
 * problem, never a statement about the agent. The host refuses in three wordings: "company context
 * is required" (no invocation active at all, the usual case), "missing, expired, or unknown
 * invocation scope" (another invocation active) and "requested company ... scoped to company ...".
 */

function isScopeRefusal(error: unknown): boolean {
  if (
    (
      error as {
        code?: unknown;
      } | null
    )?.code === INVOCATION_SCOPE_DENIED
  )
    return true;
  return /is not allowed to perform "[^"]+": (company context is required|.*invocation scope|requested company|the current invocation is scoped)/i.test(
    errorMessage(error),
  );
}
function isAgentRefusal(error: unknown): boolean {
  if (isScopeRefusal(error)) return false;
  return /not invokable|agent not found|no longer exists|paused|budget|company is not active|wakeup was skipped|over (the )?limit|spending limit/i.test(
    errorMessage(error),
  );
}
async function hostAcceptsCalls(
  ctx: PluginContext,
  companyId: string,
): Promise<boolean> {
  try {
    await ctx.agents.list({
      companyId,
      limit: 1,
    });
    return true;
  } catch (error) {
    return !isScopeRefusal(error);
  }
}
export { errorMessage, isScopeRefusal, isAgentRefusal, hostAcceptsCalls };
