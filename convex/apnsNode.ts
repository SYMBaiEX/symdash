"use node";

import http2 from "node:http2";
import { SignJWT, importPKCS8 } from "jose";
import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";

const payload = v.object({ title: v.string(), body: v.optional(v.string()), url: v.optional(v.string()), tag: v.optional(v.string()) });
const MAX_TITLE = 178;
const MAX_BODY = 178;
const MAX_ROUTE = 512;

export function apnsText(value: string | undefined, max: number): string | undefined {
  if (!value) return undefined;
  return value.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max) || undefined;
}
export function apnsRoute(value: string | undefined): string {
  const route = value?.trim() || "/command-center";
  return route.startsWith("/") && !route.startsWith("//") && route.length <= MAX_ROUTE ? route : "/command-center";
}

async function providerToken(): Promise<string | null> {
  const teamId = process.env.APNS_TEAM_ID;
  const keyId = process.env.APNS_KEY_ID;
  const privateKey = process.env.APNS_PRIVATE_KEY?.replace(/\\n/g, "\n");
  if (!teamId || !keyId || !privateKey) return null;
  const key = await importPKCS8(privateKey, "ES256");
  return await new SignJWT({}).setProtectedHeader({ alg: "ES256", kid: keyId }).setIssuer(teamId).setIssuedAt().sign(key);
}

export const deliver = internalAction({
  args: { userId: v.id("users"), payload },
  handler: async (ctx, args): Promise<{ sent: number }> => {
    const authorization = await providerToken().catch(() => null);
    if (!authorization) { console.error("[apns] APNs credentials missing or invalid"); return { sent: 0 }; }
    const devices = await ctx.runQuery(internal.apns.getForUser, { userId: args.userId, limit: 50 });
    const configuredEnvironment = process.env.APNS_ENVIRONMENT === "production" ? "production" : "development";
    const topic = process.env.APNS_TOPIC ?? "com.symxlabs.symdash";
    const title = apnsText(args.payload.title, MAX_TITLE) ?? "SYMDash";
    const body = apnsText(args.payload.body, MAX_BODY);
    const route = apnsRoute(args.payload.url);
    let sent = 0;
    await Promise.all(devices.map(async (device) => {
      const environment = device.environment ?? configuredEnvironment;
      const host = environment === "production" ? "api.push.apple.com" : "api.sandbox.push.apple.com";
      const client = http2.connect(`https://${host}`);
      try {
        const result = await new Promise<{ status: number; body: string }>((resolve, reject) => {
          const req = client.request({ ":method": "POST", ":path": `/3/device/${device.token}`, authorization: `bearer ${authorization}`, "apns-topic": topic, "apns-push-type": "alert", "apns-priority": "10" });
          let response = "";
          client.once("error", reject);
          req.setEncoding("utf8"); req.on("data", (chunk) => { response += chunk; });
          req.on("response", (headers) => {
            req.on("end", () => resolve({ status: Number(headers[":status"] ?? 0), body: response }));
          });
          req.on("error", reject);
          req.setTimeout(10_000, () => {
            req.close(http2.constants.NGHTTP2_CANCEL);
            reject(new Error("APNs request timed out"));
          });
          req.end(JSON.stringify({ aps: { alert: { title, ...(body ? { body } : {}) }, sound: "default", ...(args.payload.tag ? { "thread-id": apnsText(args.payload.tag, 64) } : {}) }, route }));
        });
        if (result.status === 200) sent += 1;
        else if (/\"reason\"\s*:\s*\"(?:BadDeviceToken|Unregistered)\"/.test(result.body)) {
          await ctx.runMutation(internal.apns.pruneByToken, { token: device.token });
        } else console.error("[apns] delivery failed", result.status);
      } catch (error) { console.error("[apns] delivery error", error); } finally { client.close(); }
    }));
    return { sent };
  },
});
