import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { auth } from "./auth";

const http = httpRouter();

// Mounts /api/auth/* routes used by Convex Auth.
auth.addHttpRoutes(http);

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
  if (secret) {
    const token = new URL(request.url).searchParams.get("token");
    if (token !== secret) {
      return new Response("unauthorized", { status: 401 });
    }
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

export default http;
