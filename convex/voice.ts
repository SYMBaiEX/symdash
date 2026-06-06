"use node";

import { action } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { AccessToken } from "livekit-server-sdk";

/**
 * Voice token minting (Node.js runtime).
 *
 * This module runs in Node because the LiveKit server SDK's `AccessToken`
 * builder depends on Node crypto. Convex requires Node-only code to live in a
 * `"use node"` module, and such modules may contain ONLY actions — so the
 * presence mutations + the `listVoicePresence` query live in
 * `convex/voiceData.ts` (default JS runtime), and the access-check internalQuery
 * `resolveRoomForToken` lives there too. This file holds just `getToken`.
 *
 * Required env vars (set with `npx convex env set ...`):
 *   - LIVEKIT_URL        (e.g. wss://your-project.livekit.cloud)
 *   - LIVEKIT_API_KEY
 *   - LIVEKIT_API_SECRET
 * If ANY are missing, `getToken` returns `{ configured: false }` so the client
 * renders a graceful "voice not configured" hint instead of crashing.
 */

/**
 * Mint a LiveKit join token for the per-room voice channel.
 *
 * Access: the caller MUST have access to the room's company. We verify this by
 * running `voiceData.resolveRoomForToken` (an internalQuery) with the action's
 * propagated identity — it returns `null` when the viewer lacks access, in
 * which case we throw. The LiveKit room name is the chat room id (one voice
 * channel per chat room).
 *
 * Returns one of:
 *   - `{ configured: false }`                          — env not set
 *   - `{ configured: true, token, url, identity }`     — ready to connect
 */
export const getToken = action({
  args: { roomId: v.id("chatRooms") },
  handler: async (
    ctx,
    args,
  ): Promise<
    | { configured: false }
    | { configured: true; token: string; url: string; identity: string }
  > => {
    // Authorize: resolve the room + viewer identity (null === no access).
    const resolved = await ctx.runQuery(
      internal.voiceData.resolveRoomForToken,
      { roomId: args.roomId },
    );
    if (!resolved) throw new Error("No access to this room");

    const url = process.env.LIVEKIT_URL;
    const apiKey = process.env.LIVEKIT_API_KEY;
    const apiSecret = process.env.LIVEKIT_API_SECRET;
    if (!url || !apiKey || !apiSecret) {
      return { configured: false };
    }

    // Identity is the user id (stable, unique per viewer); name is the human
    // display name shown to other participants.
    const identity = String(resolved.userId);
    const at = new AccessToken(apiKey, apiSecret, {
      identity,
      name: resolved.displayName,
      ttl: "2h",
    });
    at.addGrant({
      roomJoin: true,
      room: String(args.roomId),
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    });

    const token = await at.toJwt();
    return { configured: true, token, url, identity };
  },
});
