import { integrationByKey, type RiskLevel } from "@/lib/catalog";

/**
 * Workflow action-tool metadata — the SHARED contract between the builder UI
 * and the engine's dispatch bus.
 *
 * The catalog (lib/catalog.ts) declares which tools an integration *advertises*;
 * this module declares which of those are actually EXECUTABLE by the workflow
 * engine today (convex/lib/wfActions.ts holds the matching server executors —
 * the two lists must stay in lockstep, enforced by the executor lookup failing
 * the step loudly for anything not implemented). The node config panel only
 * offers executable tools, so a green "succeeded" step always means a real
 * external call happened.
 */

export interface ActionToolMeta {
  integrationKey: string;
  toolName: string;
  description: string;
  risk: RiskLevel;
  /** Prefill for the node's args editor when the tool is selected. */
  argsExample: string;
  /** One-line parameter cheat-sheet rendered under the tool picker. */
  argsHint: string;
}

export const EXECUTABLE_ACTIONS: ActionToolMeta[] = [
  {
    integrationKey: "tinyfish",
    toolName: "web_search",
    description: "Search the live web; returns structured results (title, snippet, url).",
    risk: "low",
    argsExample: '{ "query": "{{input.query}}" }',
    argsHint: "query (string, required) — falls back to payload.query when omitted.",
  },
  {
    integrationKey: "stripe",
    toolName: "list_charges",
    description: "List recent charges from the Stripe account.",
    risk: "low",
    argsExample: '{ "limit": 10 }',
    argsHint: "limit (number, 1–100, default 10) · customer (string id, optional)",
  },
  {
    integrationKey: "stripe",
    toolName: "create_payment_link",
    description: "Create a shareable Stripe payment link for an existing price.",
    risk: "high",
    argsExample: '{ "price": "price_…", "quantity": 1 }',
    argsHint: "price (string id, required) · quantity (number, default 1)",
  },
  {
    integrationKey: "printful",
    toolName: "list_orders",
    description: "List orders in the Printful store.",
    risk: "low",
    argsExample: '{ "limit": 10 }',
    argsHint: "limit (number, default 10) · status (string, optional, e.g. \"draft\")",
  },
  {
    integrationKey: "printful",
    toolName: "create_order",
    description:
      "Create a Printful print-on-demand order. Created as a DRAFT unless confirm is true.",
    risk: "high",
    argsExample:
      '{ "recipient": { "name": "{{input.name}}", "address1": "…", "city": "…", "country_code": "US", "zip": "…" }, "items": [{ "variant_id": 1, "quantity": 1, "files": [{ "url": "…" }] }] }',
    argsHint:
      "recipient (object, required) · items (array, required) · confirm (boolean, default false = draft)",
  },
];

/** Tools the engine can execute for one integration. */
export function executableActionsFor(integrationKey: string): ActionToolMeta[] {
  return EXECUTABLE_ACTIONS.filter((a) => a.integrationKey === integrationKey);
}

/** The integrations that have at least one executable tool, for the picker. */
export function executableIntegrations(): Array<{ key: string; name: string }> {
  const keys = Array.from(new Set(EXECUTABLE_ACTIONS.map((a) => a.integrationKey)));
  return keys.map((key) => ({ key, name: integrationByKey(key)?.name ?? key }));
}

export function actionToolMeta(
  integrationKey: string,
  toolName: string,
): ActionToolMeta | undefined {
  return EXECUTABLE_ACTIONS.find(
    (a) => a.integrationKey === integrationKey && a.toolName === toolName,
  );
}
