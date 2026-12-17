/*
  Shared Quant usage-limit and out-of-usage error translation for metered
  member tools (Quant, Hosted Vela chart control, chart peek).
*/
import type { CallToolResult } from "@modelcontextprotocol/server";
import type { AppApiError } from "../../platform/app-client.js";
import { ok } from "./result.js";

export const USAGE_URL = "https://app.luxalgo.com/account/usage";
export const UPGRADE_URL = "https://app.luxalgo.com/account/plan";

const USAGE_LIMIT_WIRE = /^USAGE_LIMIT_REACHED:(session|weekly):(.+)$/;

/**
 * Translates an AppApiError caused by Quant usage exhaustion (402 or 429 usage limit)
 * into a plain-English error result with direct extra-usage and plan-upgrade links.
 * Returns null for non-usage errors (such as ordinary per-minute rate limits).
 */
export function usageLimitError(error: AppApiError, what: string): CallToolResult | null {
  const wire = USAGE_LIMIT_WIRE.exec(error.message.trim());
  if (wire) {
    const windowName = wire[1] === "session" ? "session" : "weekly";
    const resetsAt = wire[2]!;
    return {
      ...ok(
        `${what}: You've reached your Quant ${windowName} usage limit (resets ${resetsAt}). Add extra usage or turn on auto-reload at ${USAGE_URL}, or upgrade your plan at ${UPGRADE_URL}.`,
        { error_code: "usage_limit_reached", window: wire[1], resets_at: resetsAt, usage_url: USAGE_URL, upgrade_url: UPGRADE_URL },
      ),
      isError: true,
    };
  }
  if (error.status === 402 || /out of Quant usage|not enough credits/i.test(error.message)) {
    const hasLink = /https?:\/\//.test(error.message);
    const message = hasLink
      ? error.message
      : `You're out of Quant usage. Add extra usage at ${USAGE_URL} or upgrade your plan at ${UPGRADE_URL}.`;
    return {
      ...ok(`${what}: ${message}`, { error_code: "insufficient_usage", usage_url: USAGE_URL, upgrade_url: UPGRADE_URL }),
      isError: true,
    };
  }
  if (error.status === 429 && /usage limit|weekly limit|session limit/i.test(error.message)) {
    const hasLink = /https?:\/\//.test(error.message);
    const message = hasLink
      ? error.message
      : `${error.message} Add extra usage at ${USAGE_URL} or upgrade your plan at ${UPGRADE_URL}.`;
    return {
      ...ok(`${what}: ${message}`, { error_code: "usage_limit_reached", usage_url: USAGE_URL, upgrade_url: UPGRADE_URL }),
      isError: true,
    };
  }
  return null;
}
