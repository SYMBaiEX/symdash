"use node";

import webpush from "web-push";
import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";

/**
 * Web Push delivery (Node runtime — `web-push` needs Node crypto).
 *
 * VAPID keys come from the Convex deployment environment:
 *   npx convex env set VAPID_PUBLIC_KEY  <public>
 *   npx convex env set VAPID_PRIVATE_KEY <private>
 *   npx convex env set VAPID_SUBJECT     mailto:you@example.com   (optional)
 *
 * The same public key must also be exposed to the browser as
 * NEXT_PUBLIC_VAPID_PUBLIC_KEY so the client can subscribe with it.
 */

const PUBLIC_KEY =
  process.env.VAPID_PUBLIC_KEY ?? process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
const PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY;
const SUBJECT = process.env.VAPID_SUBJECT ?? "mailto:notifications@spacecase.app";

let configured = false;
function ensureConfigured(): boolean {
  if (configured) return true;
  if (!PUBLIC_KEY || !PRIVATE_KEY) {
    console.error(
      "[push] VAPID keys missing — set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY in the Convex env.",
    );
    return false;
  }
  webpush.setVapidDetails(SUBJECT, PUBLIC_KEY, PRIVATE_KEY);
  configured = true;
  return true;
}

const pushPayload = v.object({
  title: v.string(),
  body: v.optional(v.string()),
  url: v.optional(v.string()),
  icon: v.optional(v.string()),
  badge: v.optional(v.string()),
  tag: v.optional(v.string()),
  data: v.optional(v.any()),
});

export const deliver = internalAction({
  args: {
    userId: v.id("users"),
    payload: pushPayload,
  },
  handler: async (ctx, args): Promise<{ sent: number }> => {
    if (!ensureConfigured()) return { sent: 0 };

    const subs = await ctx.runQuery(internal.push.getForUser, {
      userId: args.userId,
    });
    if (subs.length === 0) return { sent: 0 };

    const body = JSON.stringify(args.payload);
    let sent = 0;

    await Promise.all(
      subs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            body,
          );
          sent += 1;
        } catch (err: unknown) {
          const statusCode =
            typeof err === "object" && err !== null && "statusCode" in err
              ? (err as { statusCode?: number }).statusCode
              : undefined;
          // 404/410 mean the subscription is gone — prune it.
          if (statusCode === 404 || statusCode === 410) {
            await ctx.runMutation(internal.push.deleteByEndpoint, {
              endpoint: sub.endpoint,
            });
          } else {
            console.error("[push] send failed", statusCode ?? err);
          }
        }
      }),
    );

    return { sent };
  },
});
