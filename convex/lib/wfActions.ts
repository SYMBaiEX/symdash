import { EXECUTABLE_ACTIONS } from "@/lib/workflowActions";

/**
 * wfActions — the workflow engine's integration tool-dispatch bus.
 *
 * The `action` node names an integration tool (integrationKey + toolName +
 * args). This module maps those names onto REAL external API calls. The
 * client-facing list of what's executable lives in lib/workflowActions.ts
 * (shared metadata, drives the node config picker); every entry there MUST
 * have an executor here — `assertRegistryComplete` below makes a drifted
 * registry fail at module load instead of at run time.
 *
 * Executors throw on any failure (missing args, HTTP error, API error body) —
 * the engine catches and records an honest failed step. They return the
 * trimmed, JSON-safe output that becomes the running payload.
 */

export interface ActionCallContext {
  /** The resolved credential (vault first, env fallback). */
  apiKey: string;
  /** The node's args after {{path}}/{{steps.*}} interpolation. */
  args: Record<string, unknown>;
  /** The running payload as it stood before this node. */
  payload: unknown;
}

export type ActionExecutor = (call: ActionCallContext) => Promise<unknown>;

// ── helpers ──────────────────────────────────────────────────────────────────

function str(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
}

function num(v: unknown): number | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() && Number.isFinite(Number(v))) {
    return Number(v);
  }
  return undefined;
}

/** Read an API's error body for a useful message instead of just the status. */
async function apiError(res: Response, provider: string): Promise<Error> {
  let detail = "";
  try {
    const body = (await res.json()) as Record<string, unknown>;
    const err = body.error as Record<string, unknown> | string | undefined;
    detail =
      typeof err === "string"
        ? err
        : str(err?.message) ?? str(body.message) ?? str(body.result) ?? "";
  } catch {
    // Non-JSON error body — the status alone will have to do.
  }
  return new Error(
    `${provider} returned HTTP ${res.status}${detail ? `: ${detail}` : ""}`,
  );
}

/**
 * Stripe's API is form-encoded with bracket notation for nested fields
 * (line_items[0][price]=…). Flatten a JSON-ish object accordingly.
 */
export function stripeFormEncode(
  obj: Record<string, unknown>,
  prefix = "",
  out: URLSearchParams = new URLSearchParams(),
): URLSearchParams {
  for (const [key, value] of Object.entries(obj)) {
    if (value === undefined || value === null) continue;
    const name = prefix ? `${prefix}[${key}]` : key;
    if (Array.isArray(value)) {
      value.forEach((item, i) => {
        if (item !== null && typeof item === "object") {
          stripeFormEncode(item as Record<string, unknown>, `${name}[${i}]`, out);
        } else {
          out.append(`${name}[${i}]`, String(item));
        }
      });
    } else if (typeof value === "object") {
      stripeFormEncode(value as Record<string, unknown>, name, out);
    } else {
      out.append(name, String(value));
    }
  }
  return out;
}

// ── executors ────────────────────────────────────────────────────────────────

const tinyfishWebSearch: ActionExecutor = async ({ apiKey, args, payload }) => {
  // Fall back to common payload spots so a bare trigger → search chain works.
  const p = (payload ?? {}) as Record<string, unknown>;
  const input = (p.input ?? {}) as Record<string, unknown>;
  const query =
    str(args.query) ?? str(p.query) ?? str(input.query) ?? str(p.text);
  if (!query) {
    throw new Error("web_search needs a `query` argument (or payload.query).");
  }
  const u = new URL("https://api.search.tinyfish.ai");
  u.searchParams.set("query", query);
  const res = await fetch(u.toString(), {
    method: "GET",
    headers: { "X-API-Key": apiKey },
  });
  if (!res.ok) throw await apiError(res, "TinyFish");
  const data = (await res.json().catch(() => ({}))) as {
    results?: Array<Record<string, unknown>>;
    total_results?: number;
  };
  const results = Array.isArray(data.results) ? data.results.slice(0, 10) : [];
  return {
    query,
    total_results: data.total_results ?? results.length,
    results,
  };
};

const stripeListCharges: ActionExecutor = async ({ apiKey, args }) => {
  const limit = Math.max(1, Math.min(100, num(args.limit) ?? 10));
  const u = new URL("https://api.stripe.com/v1/charges");
  u.searchParams.set("limit", String(limit));
  const customer = str(args.customer);
  if (customer) u.searchParams.set("customer", customer);
  const res = await fetch(u.toString(), {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!res.ok) throw await apiError(res, "Stripe");
  const data = (await res.json()) as {
    data?: Array<Record<string, unknown>>;
    has_more?: boolean;
  };
  const charges = (data.data ?? []).map((c) => ({
    id: c.id,
    amount: c.amount,
    currency: c.currency,
    status: c.status,
    description: c.description ?? null,
    customer: c.customer ?? null,
    created: c.created,
    receipt_url: c.receipt_url ?? null,
  }));
  return { count: charges.length, has_more: data.has_more ?? false, charges };
};

const stripeCreatePaymentLink: ActionExecutor = async ({ apiKey, args }) => {
  const price = str(args.price);
  if (!price) {
    throw new Error(
      "create_payment_link needs a `price` argument (a Stripe price id, price_…).",
    );
  }
  const quantity = Math.max(1, num(args.quantity) ?? 1);
  const body = stripeFormEncode({
    line_items: [{ price, quantity }],
  });
  const res = await fetch("https://api.stripe.com/v1/payment_links", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: body.toString(),
  });
  if (!res.ok) throw await apiError(res, "Stripe");
  const link = (await res.json()) as Record<string, unknown>;
  return { id: link.id, url: link.url, active: link.active, price, quantity };
};

const printfulListOrders: ActionExecutor = async ({ apiKey, args }) => {
  const u = new URL("https://api.printful.com/orders");
  u.searchParams.set("limit", String(Math.max(1, num(args.limit) ?? 10)));
  const status = str(args.status);
  if (status) u.searchParams.set("status", status);
  const res = await fetch(u.toString(), {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!res.ok) throw await apiError(res, "Printful");
  const data = (await res.json()) as {
    result?: Array<Record<string, unknown>>;
    paging?: { total?: number };
  };
  const orders = (data.result ?? []).map((o) => ({
    id: o.id,
    external_id: o.external_id ?? null,
    status: o.status,
    created: o.created,
    recipient: (o.recipient as Record<string, unknown> | undefined)?.name ?? null,
    items: Array.isArray(o.items) ? o.items.length : 0,
    costs: (o.costs as Record<string, unknown> | undefined)?.total ?? null,
  }));
  return { total: data.paging?.total ?? orders.length, orders };
};

const printfulCreateOrder: ActionExecutor = async ({ apiKey, args }) => {
  const recipient = args.recipient;
  const items = args.items;
  if (!recipient || typeof recipient !== "object") {
    throw new Error("create_order needs a `recipient` object (name, address1, city, country_code, zip).");
  }
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error("create_order needs a non-empty `items` array (variant_id, quantity, files).");
  }
  // Drafts by default — a workflow must opt in (confirm: true) to send a
  // real order to fulfillment.
  const confirm = args.confirm === true;
  const u = new URL("https://api.printful.com/orders");
  u.searchParams.set("confirm", confirm ? "1" : "0");
  const res = await fetch(u.toString(), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ recipient, items }),
  });
  if (!res.ok) throw await apiError(res, "Printful");
  const data = (await res.json()) as { result?: Record<string, unknown> };
  const order = data.result ?? {};
  return {
    id: order.id,
    status: order.status,
    confirmed: confirm,
    dashboard_url: order.dashboard_url ?? null,
    costs: (order.costs as Record<string, unknown> | undefined)?.total ?? null,
  };
};

// ── registry ─────────────────────────────────────────────────────────────────

const REGISTRY: Record<string, Record<string, ActionExecutor>> = {
  tinyfish: { web_search: tinyfishWebSearch },
  stripe: {
    list_charges: stripeListCharges,
    create_payment_link: stripeCreatePaymentLink,
  },
  printful: {
    list_orders: printfulListOrders,
    create_order: printfulCreateOrder,
  },
};

export function getActionExecutor(
  integrationKey: string,
  toolName: string,
): ActionExecutor | undefined {
  return REGISTRY[integrationKey]?.[toolName];
}

/** The tool names the bus can run for one integration (for error messages). */
export function executorToolNames(integrationKey: string): string[] {
  return Object.keys(REGISTRY[integrationKey] ?? {});
}

// The shared metadata (what the builder offers) and this registry (what the
// engine runs) must agree — fail at import time if they drift.
function assertRegistryComplete(): void {
  for (const meta of EXECUTABLE_ACTIONS) {
    if (!REGISTRY[meta.integrationKey]?.[meta.toolName]) {
      throw new Error(
        `wfActions registry is missing an executor for ${meta.integrationKey}.${meta.toolName} ` +
          "(declared executable in lib/workflowActions.ts).",
      );
    }
  }
}
assertRegistryComplete();
