import { ConvexHttpClient } from "convex/browser";
import type { Id } from "@/convex/_generated/dataModel";
import { importJWK, SignJWT, type JWK } from "jose";
import { getMcpIssuer } from "./oauth";

export async function convexClientAs(userId: Id<"users">): Promise<ConvexHttpClient> {
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
  const privateJwk = process.env.MCP_CONVEX_JWT_PRIVATE_JWK;
  if (!convexUrl || !privateJwk) {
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
    .setExpirationTime(now + 120)
    .sign(key);
  const client = new ConvexHttpClient(convexUrl);
  client.setAuth(token);
  return client;
}
