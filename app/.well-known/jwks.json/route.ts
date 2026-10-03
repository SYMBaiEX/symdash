import type { JWK } from "jose";

export const dynamic = "force-dynamic";

export function GET() {
  const raw = process.env.MCP_CONVEX_JWT_PRIVATE_JWK;
  if (!raw) return Response.json({ keys: [] }, { status: 503 });
  try {
    const key = JSON.parse(raw) as JWK;
    if (key.kty !== "RSA" || typeof key.n !== "string" || typeof key.e !== "string") {
      return Response.json({ error: "Invalid signing key" }, { status: 503 });
    }
    const { kty, n, e, kid, alg } = key;
    return Response.json(
      { keys: [{ kty, n, e, ...(kid ? { kid } : {}), alg: alg ?? "RS256", use: "sig" }] },
      { headers: { "Cache-Control": "public, max-age=300, stale-while-revalidate=300" } },
    );
  } catch {
    return Response.json({ error: "Invalid signing key" }, { status: 503 });
  }
}
