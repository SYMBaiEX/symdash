import { ConvexHttpClient } from "convex/browser";
import type { Id } from "@/convex/_generated/dataModel";
import { importJWK, SignJWT, type JWK } from "jose";
import { getMcpIssuer } from "./oauth";

export async function mintConvexJwt(
  userId: Id<"users">,
  ttlSeconds = 120,
): Promise<string> {
  const privateJwk = process.env.MCP_CONVEX_JWT_PRIVATE_JWK;
  if (!privateJwk || !Number.isInteger(ttlSeconds) || ttlSeconds < 30 || ttlSeconds > 60 * 60) {
    throw new Error("MCP Convex authentication is not configured");
  }
  const jwk = JSON.parse(privateJwk) as JWK & { kid?: string };
  const key = await importJWK(jwk, "RS256");
  const now = Math.floor(Date.now() / 1000);
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: "RS256", ...(jwk.kid ? { kid: jwk.kid } : {}) })
    .setIssuer(getMcpIssuer())
    .setAudience("convex")
    .setSubject(String(userId))
    .setIssuedAt(now)
    .setExpirationTime(now + ttlSeconds)
    .sign(key);
  return token;
}

export async function convexClientAs(userId: Id<"users">): Promise<ConvexHttpClient> {
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!convexUrl) throw new Error("MCP Convex URL is not configured");
  const token = await mintConvexJwt(userId);
  const client = new ConvexHttpClient(convexUrl);
  client.setAuth(token);
  return client;
}
