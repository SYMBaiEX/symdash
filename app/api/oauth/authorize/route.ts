import {
  authorizationErrorRedirect,
  getMcpIssuer,
  getMcpResource,
  isAllowedChatGPTClientId,
  isAllowedChatGPTRedirectUri,
  parseScopes,
  validateChatGPTClient,
} from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";

function badRequest(message: string) {
  return new Response(message, { status: 400, headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: Request) {
  const issuer = getMcpIssuer();
  const params = new URL(request.url).searchParams;
  const clientId = params.get("client_id") ?? "";
  const redirectUri = params.get("redirect_uri") ?? "";
  const state = params.get("state");
  const safeState = state && state.length <= 512 ? state : null;

  if (
    !isAllowedChatGPTClientId(clientId) ||
    !isAllowedChatGPTRedirectUri(redirectUri) ||
    !(await validateChatGPTClient(clientId, redirectUri))
  ) {
    return badRequest("Unsupported OAuth client or redirect URI.");
  }

  const sendError = (error: string) =>
    Response.redirect(authorizationErrorRedirect(redirectUri, safeState, error, issuer), 302);

  if (!state || state.length > 512) return sendError("invalid_request");
  if (params.get("response_type") !== "code") return sendError("unsupported_response_type");
  if (params.get("code_challenge_method") !== "S256") return sendError("invalid_request");
  const challenge = params.get("code_challenge") ?? "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(challenge)) return sendError("invalid_request");
  if (params.get("resource") !== getMcpResource()) return sendError("invalid_target");

  let scopes: string[];
  try {
    scopes = parseScopes(params.get("scope"));
  } catch {
    return sendError("invalid_scope");
  }

  const authorization = new URL("/oauth/authorize", issuer);
  authorization.searchParams.set("client_id", clientId);
  authorization.searchParams.set("redirect_uri", redirectUri);
  authorization.searchParams.set("resource", getMcpResource());
  authorization.searchParams.set("scope", scopes.join(" "));
  authorization.searchParams.set("state", state);
  authorization.searchParams.set("code_challenge", challenge);
  authorization.searchParams.set("code_challenge_method", "S256");
  return Response.redirect(authorization, 302);
}
