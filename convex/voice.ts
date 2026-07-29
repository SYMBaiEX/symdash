import { action, internalAction } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { VOICE_MEETING_CONFIG_VERSION } from "./voiceData";
import { realtimeKitCaptionLanguage } from "./lib/realtimekit";

/**
 * Voice/video token minting — Cloudflare RealtimeKit.
 *
 * Generalized over call SCOPES (one system for every conversation type):
 *   - "room"  → a company voice channel / agent DM (chatRooms)
 *   - "dm"    → a 1:1 user↔user DM (directThreads)
 *   - "group" → a group DM (dmGroups)
 *
 * Each target maps to ONE persistent RealtimeKit meeting, created lazily on
 * first join and bound via `voiceData.setMeetingId`. To join, the client needs
 * a per-user participant `authToken`, minted here via the RealtimeKit REST API.
 *
 * Required Convex env vars:
 *   - REALTIMEKIT_ACCOUNT_ID, REALTIMEKIT_APP_ID, REALTIMEKIT_API_TOKEN
 * Optional preset names (defaults shown):
 *   - REALTIMEKIT_PRESET_HOST   ("group_call_host")
 *   - REALTIMEKIT_PRESET_MEMBER ("group_call_participant")
 *   - REALTIMEKIT_CAPTION_LANGUAGE ("multi" by default; supported real-time
 *     language code only)
 * If any required var is missing, returns `{ configured: false }`.
 */

const RTK_API_BASE = "https://api.cloudflare.com/client/v4";

/** Unwrap a Cloudflare API response envelope ({ success, data | result }). */
function unwrap<T>(json: unknown): T {
  const j = json as { success?: boolean; data?: T; result?: T; errors?: unknown };
  if (j && j.success === false) {
    throw new Error(`RealtimeKit API error: ${JSON.stringify(j.errors)}`);
  }
  return (j?.data ?? j?.result ?? (j as T)) as T;
}

/**
 * Decode a JWT's `exp` claim (seconds) to epoch ms. Returns null if the token
 * isn't a parseable JWT — callers then skip caching and re-mint next time.
 */
function jwtExpMs(token: string): number | null {
  const parts = token.split(".");
  if (parts.length < 2) return null;
  try {
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const exp = (JSON.parse(atob(padded)) as { exp?: number }).exp;
    return typeof exp === "number" ? exp * 1000 : null;
  } catch {
    return null;
  }
}

export const getToken = action({
  args: {
    scope: v.union(v.literal("room"), v.literal("dm"), v.literal("group")),
    scopeId: v.string(),
  },
  handler: async (
    ctx,
    args,
  ): Promise<
    | { configured: false }
    | {
        configured: true;
        token: string;
        identity: string;
        displayName: string;
      }
  > => {
    // Authorize + resolve call context (null === no access).
    const resolved = await ctx.runQuery(internal.voiceData.resolveCallTarget, {
      scope: args.scope,
      scopeId: args.scopeId,
    });
    if (!resolved) throw new Error("No access to this call");

    const accountId = process.env.REALTIMEKIT_ACCOUNT_ID;
    const appId = process.env.REALTIMEKIT_APP_ID;
    const apiToken = process.env.REALTIMEKIT_API_TOKEN;
    if (!accountId || !appId || !apiToken) {
      return { configured: false };
    }
    const hostPreset = process.env.REALTIMEKIT_PRESET_HOST ?? "group_call_host";
    const memberPreset =
      process.env.REALTIMEKIT_PRESET_MEMBER ?? "group_call_participant";
    const captionLanguage = realtimeKitCaptionLanguage(
      process.env.REALTIMEKIT_CAPTION_LANGUAGE,
    );

    const base = `${RTK_API_BASE}/accounts/${accountId}/realtime/kit/${appId}`;
    const headers = {
      Authorization: `Bearer ${apiToken}`,
      "Content-Type": "application/json",
    };

    // 1) Ensure the target's persistent meeting exists AND is on the current
    //    config version. A bound-but-stale meeting (created under an older
    //    ai_config) is recreated lazily here so config changes apply without
    //    recreating channels. Legacy unstamped meetings are grandfathered as
    //    current (stamped, not recreated) to avoid needless churn.
    let meetingId = resolved.realtimeMeetingId;
    let stale = false;
    if (meetingId) {
      const ver = await ctx.runQuery(internal.voiceData.meetingConfigVersion, {
        meetingId,
      });
      if (ver === null) {
        await ctx.runMutation(internal.voiceData.stampMeetingVersion, {
          meetingId,
          configVersion: VOICE_MEETING_CONFIG_VERSION,
        });
      } else if (ver < VOICE_MEETING_CONFIG_VERSION) {
        stale = true;
      }
    }
    if (!meetingId || stale) {
      // Live captions are enabled for ALL calls. Language defaults to `multi`
      // automatic detection and is only configurable through a validated
      // server environment value. Post-call AI summaries are ONLY for human DM
      // / group calls — never voice channels.
      const wantSummary = args.scope === "dm" || args.scope === "group";
      const meetingBody: Record<string, unknown> = {
        title: resolved.title || "Call",
        ai_config: { transcription: { language: captionLanguage } },
      };
      if (wantSummary) {
        meetingBody.transcribe_on_end = true;
        meetingBody.summarize_on_end = true;
        (meetingBody.ai_config as Record<string, unknown>).summarization = {
          word_limit: 500,
          text_format: "markdown",
          summary_type: "team_meeting",
        };
      }
      const res = await fetch(`${base}/meetings`, {
        method: "POST",
        headers,
        body: JSON.stringify(meetingBody),
      });
      if (!res.ok) {
        throw new Error(
          `RealtimeKit create-meeting failed (${res.status}): ${await res.text()}`,
        );
      }
      const created = unwrap<{ id: string }>(await res.json());
      const bound = await ctx.runMutation(internal.voiceData.setMeetingId, {
        scope: args.scope,
        scopeId: args.scopeId,
        meetingId: created.id,
        configVersion: VOICE_MEETING_CONFIG_VERSION,
        force: stale,
      });
      meetingId = bound.meetingId;
    }

    // 2) Reuse a still-valid cached participant token, or mint a new one.
    //    RealtimeKit tokens are reusable JWTs ("a participant can join multiple
    //    live sessions of the same meeting over time"), so we mint ONCE per
    //    (user, meeting) and skip the Add-Participant REST call on repeat joins.
    //    Access is still re-checked above on EVERY call (resolveCallTarget);
    //    only the token mint is cached. A recreated meeting has a new meetingId,
    //    so its cache misses and re-mints; a preset (host↔member) change too.
    const preset = resolved.isHost ? hostPreset : memberPreset;
    const identity = String(resolved.userId);

    const cached = await ctx.runQuery(internal.voiceData.getCachedVoiceToken, {
      userId: resolved.userId,
      meetingId,
    });
    if (
      cached &&
      cached.preset === preset &&
      cached.expiresAt > Date.now() + 5 * 60_000
    ) {
      return {
        configured: true,
        token: cached.token,
        identity,
        displayName: resolved.displayName,
      };
    }

    const res = await fetch(`${base}/meetings/${meetingId}/participants`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: resolved.displayName,
        preset_name: preset,
        custom_participant_id: identity,
      }),
    });
    if (!res.ok) {
      throw new Error(
        `RealtimeKit add-participant failed (${res.status}): ${await res.text()}`,
      );
    }
    const participant = unwrap<{ token: string }>(await res.json());

    // Cache the token until its JWT `exp` so future joins reuse it. If the exp
    // can't be decoded we simply don't cache (next join re-mints — safe).
    const expiresAt = jwtExpMs(participant.token);
    if (expiresAt) {
      await ctx.runMutation(internal.voiceData.cacheVoiceToken, {
        userId: resolved.userId,
        meetingId,
        preset,
        token: participant.token,
        expiresAt,
      });
    }

    return {
      configured: true,
      token: participant.token,
      identity,
      displayName: resolved.displayName,
    };
  },
});

/**
 * Mint a RealtimeKit participant token for a VOICE AGENT (the Cloudflare Worker
 * bot). Joins an existing meeting as `agent:<agentId>` with the member preset so
 * it can publish audio (TTS). Returns null when RealtimeKit isn't configured or
 * the add-participant call fails — voice is always best-effort (chat still
 * works). Called by `voiceAgents.speakViaWorker`.
 */
export const mintAgentToken = internalAction({
  args: {
    meetingId: v.string(),
    agentId: v.string(),
    agentName: v.string(),
  },
  handler: async (ctx, args): Promise<{ token: string } | null> => {
    const accountId = process.env.REALTIMEKIT_ACCOUNT_ID;
    const appId = process.env.REALTIMEKIT_APP_ID;
    const apiToken = process.env.REALTIMEKIT_API_TOKEN;
    if (!accountId || !appId || !apiToken) return null;
    const memberPreset =
      process.env.REALTIMEKIT_PRESET_MEMBER ?? "group_call_participant";
    const base = `${RTK_API_BASE}/accounts/${accountId}/realtime/kit/${appId}`;
    const headers = {
      Authorization: `Bearer ${apiToken}`,
      "Content-Type": "application/json",
    };
    try {
      const res = await fetch(
        `${base}/meetings/${args.meetingId}/participants`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            name: args.agentName,
            preset_name: memberPreset,
            custom_participant_id: `agent:${args.agentId}`,
          }),
        },
      );
      if (!res.ok) return null;
      const participant = unwrap<{ token: string }>(await res.json());
      return { token: participant.token };
    } catch {
      return null;
    }
  },
});
