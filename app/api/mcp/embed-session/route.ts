import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { mintConvexJwt } from "@/lib/mcp/convex";
import { getMcpIssuer } from "@/lib/mcp/oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EMBED_SESSION_TTL_SECONDS = 15 * 60;

function response(body: string, status: number) {
  return new Response(body, {
    status,
    headers: {
      "Cache-Control": "no-store, max-age=0",
      Pragma: "no-cache",
      "Content-Type": "text/plain; charset=utf-8",
    },
  });
}

export async function POST(request: Request) {
  const issuer = getMcpIssuer();
  if (request.headers.get("origin") !== issuer) {
    return response("Invalid request origin", 403);
  }

  const authorization = request.headers.get("authorization") ?? "";
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization);
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!match || !convexUrl) return response("Invalid session handoff", 401);

  try {
    const client = new ConvexHttpClient(convexUrl);
    const userId = await client.mutation(api.mcpOAuth.consumeEmbedCode, {
      code: match[1],
    });
    if (!userId) return response("Session handoff expired or already used", 401);

    const accessToken = await mintConvexJwt(userId as Id<"users">, EMBED_SESSION_TTL_SECONDS);
    return new Response(JSON.stringify({ accessToken, expiresIn: EMBED_SESSION_TTL_SECONDS }), {
      status: 200,
      headers: {
        "Cache-Control": "no-store, max-age=0",
        Pragma: "no-cache",
        "Content-Type": "application/json; charset=utf-8",
        "Set-Cookie": `symdash_mcp_embed=1; Max-Age=${EMBED_SESSION_TTL_SECONDS}; Path=/; Secure; HttpOnly; SameSite=None; Partitioned`,
      },
    });
  } catch {
    return response("SYMDash could not start the embedded session", 503);
  }
}
