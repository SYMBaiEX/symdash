import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { timingSafeEqual } from "./lib/crypto";

const http = httpRouter();

/**
 * Validate a client-supplied OAuth `returnOrigin` (carried in the single-use
 * state row) against the app's known origins, to prevent an OPEN REDIRECT — an
 * attacker who crafts an OAuth-initiation link with a foreign returnOrigin could
 * otherwise bounce the victim to a phishing page after the real flow completes.
 * Allowed: the canonical app origin (SITE_URL, falling back to
 * NEXT_PUBLIC_WORKOS_REDIRECT_URI) plus any in ALLOWED_RETURN_ORIGINS
 * (comma-separated). Falls back to a known-good origin when the supplied value
 * isn't allow-listed — never to the attacker's value.
 */
function safeReturnBase(returnOrigin: string): string {
  let canonical = "";
  for (const src of [
    process.env.SITE_URL,
    process.env.NEXT_PUBLIC_WORKOS_REDIRECT_URI,
  ]) {
    if (canonical || !src) continue;
    try {
      canonical = new URL(src).origin;
    } catch {
      /* skip invalid source */
    }
  }
  const allowed = new Set<string>();
  if (canonical) allowed.add(canonical);
  for (const o of (process.env.ALLOWED_RETURN_ORIGINS ?? "").split(",")) {
    const t = o.trim();
    if (!t) continue;
    try {
      allowed.add(new URL(t).origin);
    } catch {
      /* skip invalid entry */
    }
  }
  try {
    const u = new URL(returnOrigin);
    if (
      (u.protocol === "https:" || u.protocol === "http:") &&
      allowed.has(u.origin)
    ) {
      return u.origin;
    }
  } catch {
    /* invalid returnOrigin → fall through to canonical */
  }
  // Robust fallback to a known-good app origin (never the attacker's value).
  return canonical || [...allowed][0] || "";
}

/**
 * Cloudflare RealtimeKit webhook → authoritative call-presence reconciliation.
 *
 * RealtimeKit posts meeting/participant lifecycle events here. We use them as a
 * BACKSTOP for `voicePresence` (the client also writes presence, but a crashed
 * tab can leave a stale row — `participantLeft` / `meeting.ended` clean it up).
 *
 * Auth: RealtimeKit's HMAC signature scheme is under-documented, so we gate on
 * a shared secret passed as a `?token=` query param on the registered webhook
 * URL (only Cloudflare + us know it; HTTPS protects it in transit). If
 * REALTIMEKIT_WEBHOOK_SECRET is set, a mismatching/absent token is rejected.
 *
 * Events handled: meeting.participantJoined, meeting.participantLeft,
 * meeting.ended (other events are accepted with 200 and ignored). We always
 * answer 2xx quickly so RealtimeKit doesn't retry.
 */
const realtimekitWebhook = httpAction(async (ctx, request) => {
  const secret = process.env.REALTIMEKIT_WEBHOOK_SECRET;
  // Auth is MANDATORY: without a shared secret we can't tell a real RealtimeKit
  // event from a forged one, so refuse rather than process unauthenticated
  // presence writes. Presence is also written client-side, so a 503 here only
  // drops the backstop — it never breaks a live call. Set
  // REALTIMEKIT_WEBHOOK_SECRET on the Convex deployment to enable the webhook.
  if (!secret) {
    return new Response("webhook auth not configured", { status: 503 });
  }
  // The webhook URL is registered in the RealtimeKit dashboard with the shared
  // secret as a `?token=` query param (they don't let us pin a custom header),
  // so we keep that transport but compare in constant time to avoid leaking the
  // secret through response-timing analysis.
  const token = new URL(request.url).searchParams.get("token") ?? "";
  if (!timingSafeEqual(token, secret)) {
    return new Response("unauthorized", { status: 401 });
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    // Empty / non-JSON body (e.g. a registration verification ping) → ack.
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  const event = String(
    (body.event as string) ?? (body.type as string) ?? "",
  );
  const meeting = (body.meeting ??
    (body.data as Record<string, unknown> | undefined)?.meeting) as
    | Record<string, unknown>
    | undefined;
  const participant = (body.participant ??
    (body.data as Record<string, unknown> | undefined)?.participant) as
    | Record<string, unknown>
    | undefined;

  const meetingId =
    (meeting?.id as string) ??
    (body.meetingId as string) ??
    (meeting?.meetingId as string);
  const identity =
    (participant?.customParticipantId as string) ??
    (participant?.custom_participant_id as string) ??
    "";
  const displayName =
    (participant?.userDisplayName as string) ??
    (participant?.displayName as string) ??
    (participant?.name as string) ??
    "Guest";

  // meeting.summary payloads vary; the summary may be a string or an object.
  const summaryRaw =
    body.summary ??
    (body.data as Record<string, unknown> | undefined)?.summary ??
    meeting?.summary;
  const summaryText =
    typeof summaryRaw === "string"
      ? summaryRaw
      : ((summaryRaw as { text?: string; summary?: string } | undefined)?.text ??
        (summaryRaw as { text?: string; summary?: string } | undefined)
          ?.summary ??
        "");
  const meetingTitle = (meeting?.title as string) ?? "Call summary";

  try {
    if (!meetingId) {
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    if (event.endsWith("participantJoined") && identity) {
      await ctx.runMutation(internal.voiceData.webhookParticipantJoined, {
        meetingId,
        identity,
        displayName,
      });
    } else if (event.endsWith("participantLeft") && identity) {
      await ctx.runMutation(internal.voiceData.webhookParticipantLeft, {
        meetingId,
        identity,
      });
    } else if (event === "meeting.ended" || event.endsWith("meetingEnded")) {
      await ctx.runMutation(internal.voiceData.webhookMeetingEnded, {
        meetingId,
      });
    } else if (event === "meeting.summary" || event.endsWith("summary")) {
      if (summaryText) {
        await ctx.runMutation(internal.voiceData.recordCallSummary, {
          meetingId,
          title: meetingTitle,
          summary: summaryText,
        });
      }
    }
  } catch {
    // Never fail the webhook on a reconciliation hiccup — presence is best-effort.
  }

  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
});

http.route({
  path: "/realtimekit/webhook",
  method: "POST",
  handler: realtimekitWebhook,
});

/**
 * Calendar OAuth callback (Microsoft / Google). The provider redirects here with
 * `code` + `state`; we look up the single-use state (→ user + provider + return
 * origin), exchange the code, store the connection, and bounce back to the app's
 * /calendar page. One redirect URI regardless of frontend origin.
 */
const calendarOAuthCallback = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const oauthError = url.searchParams.get("error");

  if (!state) {
    return new Response("Calendar connection failed: missing state.", {
      status: 400,
    });
  }
  const decoded = await ctx.runMutation(internal.calendar.consumeState, { state });
  if (!decoded) {
    return new Response("Calendar connection expired — please try again.", {
      status: 400,
    });
  }
  const back = safeReturnBase(decoded.returnOrigin);

  if (oauthError || !code) {
    return Response.redirect(
      `${back}/calendar?calendar_error=${encodeURIComponent(oauthError ?? "nocode")}`,
      302,
    );
  }

  let ok = false;
  try {
    const res = await ctx.runAction(internal.calendar.completeOAuth, {
      provider: decoded.provider,
      code,
      userId: decoded.userId,
    });
    ok = res.ok;
  } catch {
    ok = false;
  }
  return Response.redirect(
    `${back}/calendar?${ok ? `connected=${decoded.provider}` : "calendar_error=exchange"}`,
    302,
  );
});

http.route({
  path: "/calendar/callback",
  method: "GET",
  handler: calendarOAuthCallback,
});

/**
 * Company-integration OAuth callback (GitHub, Slack, …). Mirrors the calendar
 * callback: the registered redirect URI lives on the stable Convex origin, the
 * single-use state row carries the company + integration + frontend origin,
 * and the browser bounces back to /integrations with a result query param.
 */
const integrationOAuthCallback = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const oauthError = url.searchParams.get("error");

  if (!state) {
    return new Response("Integration connection failed: missing state.", {
      status: 400,
    });
  }
  const decoded = await ctx.runMutation(internal.integrations.consumeOAuthState, {
    state,
  });
  if (!decoded) {
    return new Response("Integration connection expired — please try again.", {
      status: 400,
    });
  }
  const back = safeReturnBase(decoded.returnOrigin);
  const bounce = (param: string) =>
    Response.redirect(`${back}/integrations?${param}`, 302);

  if (oauthError || !code) {
    return bounce(`integration_error=${encodeURIComponent(oauthError ?? "nocode")}`);
  }

  let result: { ok: boolean; error?: string };
  try {
    result = await ctx.runAction(internal.integrations.completeOAuth, {
      companyId: decoded.companyId,
      integrationKey: decoded.integrationKey,
      code,
      codeVerifier: decoded.codeVerifier,
    });
  } catch {
    result = { ok: false, error: "exchange_failed" };
  }
  return bounce(
    result.ok
      ? `connected=${encodeURIComponent(decoded.integrationKey)}`
      : `integration_error=${encodeURIComponent(result.error ?? "exchange_failed")}`,
  );
});

http.route({
  path: "/integrations/callback",
  method: "GET",
  handler: integrationOAuthCallback,
});

/**
 * Workflow webhook trigger — the public inbound URL minted when a workflow
 * with a webhook trigger node is published (see workflows.publishWorkflow):
 *
 *     POST <convex .site origin>/workflows/hook/<slug>
 *
 * The unguessable slug maps to an `integrationWebhooks` row. If the trigger
 * node configured a secret, the caller must send it as an `x-webhook-secret`
 * header (mismatch/absence → 401). The JSON body becomes the run's input
 * (GET deliveries use the query params instead). Dispatch is FIRE-AND-FORGET:
 * workflows.dispatchWebhookRun creates the run row and schedules the
 * interpreter, and we answer { runId } immediately — callers poll/subscribe
 * for the result, the HTTP response never waits on the run.
 */
const workflowWebhook = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const slug = decodeURIComponent(
    url.pathname.slice("/workflows/hook/".length),
  ).replace(/\/+$/, "");
  if (!slug) return jsonResponse({ error: "not_found" }, 404);

  const providedSecret = request.headers.get("x-webhook-secret") ?? undefined;

  // POST: JSON body (non-JSON tolerated as {}). GET: query params.
  let input: unknown = {};
  if (request.method === "POST") {
    try {
      input = await request.json();
    } catch {
      input = {};
    }
  } else {
    input = Object.fromEntries(url.searchParams.entries());
  }

  const result = await ctx.runMutation(internal.workflows.dispatchWebhookRun, {
    slug,
    providedSecret,
    input,
  });

  if (!result.ok) {
    const status =
      result.code === "unauthorized" ? 401 : result.code === "paused" ? 409 : 404;
    return jsonResponse({ error: result.code }, status);
  }
  return jsonResponse({ runId: result.runId }, 200);
});

/** Small JSON Response helper for the webhook route. */
function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

http.route({
  pathPrefix: "/workflows/hook/",
  method: "POST",
  handler: workflowWebhook,
});
http.route({
  pathPrefix: "/workflows/hook/",
  method: "GET",
  handler: workflowWebhook,
});

export default http;
