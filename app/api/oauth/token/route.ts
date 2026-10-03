import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import { getMcpResource, isAllowedChatGPTClientId } from "@/lib/mcp/oauth";
import { readOAuthForm } from "@/lib/mcp/http";

export const dynamic = "force-dynamic";

function oauthError(error: string, status = 400) {
  return Response.json(
    { error },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        Pragma: "no-cache",
      },
    },
  );
}

function convexClient() {
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!url) throw new Error("NEXT_PUBLIC_CONVEX_URL is not configured");
  return new ConvexHttpClient(url);
}

export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/x-www-form-urlencoded")) {
    return oauthError("invalid_request");
  }
  if (request.headers.has("authorization")) return oauthError("invalid_client", 401);
  const form = await readOAuthForm(request);
  if (!form) return oauthError("invalid_request");
  const clientId = String(form.get("client_id") ?? "");
  const resource = String(form.get("resource") ?? "");
  if (form.has("client_secret") || form.has("client_assertion")) return oauthError("invalid_client", 401);
  if (!isAllowedChatGPTClientId(clientId)) return oauthError("invalid_client", 401);
  if (resource !== getMcpResource()) return oauthError("invalid_target");

  try {
    const client = convexClient();
    let result;
    const grantType = String(form.get("grant_type") ?? "");
    if (grantType === "authorization_code") {
      const code = String(form.get("code") ?? "");
      const codeVerifier = String(form.get("code_verifier") ?? "");
      const redirectUri = String(form.get("redirect_uri") ?? "");
      result = await client.mutation(api.mcpOAuth.exchangeAuthorizationCode, {
        code,
        codeVerifier,
        clientId,
        redirectUri,
        resource,
      });
    } else if (grantType === "refresh_token") {
      const refreshToken = String(form.get("refresh_token") ?? "");
      result = await client.mutation(api.mcpOAuth.refreshAccessToken, {
        refreshToken,
        clientId,
        resource,
      });
    } else {
      return oauthError("unsupported_grant_type");
    }
    if (!result) return oauthError("invalid_grant");
    return Response.json(result, {
      headers: { "Cache-Control": "no-store", Pragma: "no-cache" },
    });
  } catch {
    return oauthError("server_error", 500);
  }
}
