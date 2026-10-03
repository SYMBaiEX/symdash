import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import { readOAuthForm } from "@/lib/mcp/http";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/x-www-form-urlencoded")) {
    return new Response(null, { status: 200, headers: { "Cache-Control": "no-store" } });
  }
  const form = await readOAuthForm(request);
  if (!form) {
    return new Response(null, { status: 200, headers: { "Cache-Control": "no-store" } });
  }
  const token = String(form.get("token") ?? "");
  if (token) {
    const url = process.env.NEXT_PUBLIC_CONVEX_URL;
    if (!url) return new Response(null, { status: 503 });
    const client = new ConvexHttpClient(url);
    await client.mutation(api.mcpOAuth.revokeOAuthToken, { token });
  }
  return new Response(null, { status: 200, headers: { "Cache-Control": "no-store" } });
}
