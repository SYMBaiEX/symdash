import { MCP_APP_SCOPE, MCP_READ_SCOPE, MCP_WRITE_SCOPE, getMcpIssuer, getMcpResource, isAllowedOpenAIClientId, isAllowedOpenAIRedirectUri, isAllowedOpenAIOAuthPair, parseScopes, validateOpenAIClient } from "@/lib/mcp/oauth";
import { McpOAuthConsent } from "@/components/auth/McpOAuthConsent";

export const metadata = {
  title: "Connect an OpenAI app to SYMDash",
  robots: { index: false, follow: false },
};

type SearchParams = Record<string, string | string[] | undefined>;

function one(value: string | string[] | undefined): string | null {
  return typeof value === "string" ? value : null;
}

export default async function OAuthAuthorizePage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const query = await searchParams;
  const request = {
    clientId: one(query.client_id) ?? "",
    redirectUri: one(query.redirect_uri) ?? "",
    resource: one(query.resource) ?? "",
    state: one(query.state) ?? "",
    codeChallenge: one(query.code_challenge) ?? "",
    codeChallengeMethod: one(query.code_challenge_method) ?? "",
    scope: one(query.scope) ?? MCP_READ_SCOPE,
  };
  let scopes: string[] = [];
  let valid =
    isAllowedOpenAIClientId(request.clientId) &&
    isAllowedOpenAIRedirectUri(request.redirectUri) &&
    isAllowedOpenAIOAuthPair(request.clientId, request.redirectUri) &&
    request.resource === getMcpResource() &&
    request.state.length > 0 &&
    request.state.length <= 512 &&
    request.codeChallengeMethod === "S256" &&
    /^[A-Za-z0-9_-]{43}$/.test(request.codeChallenge);
  try {
    scopes = parseScopes(request.scope);
  } catch {
    valid = false;
  }
  if (valid) valid = await validateOpenAIClient(request.clientId, request.redirectUri);

  if (!valid) {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-xl items-center px-5 py-16">
        <section className="w-full rounded-3xl border border-border/70 bg-card/80 p-7 shadow-2xl">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">SYMDash connection</p>
          <h1 className="mt-3 font-heading text-2xl font-semibold">This connection request can’t be verified</h1>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">Return to ChatGPT or Codex and start the connection again. SYMDash only accepts OpenAI-published OAuth clients and their registered callbacks.</p>
        </section>
      </main>
    );
  }

  return (
    <McpOAuthConsent
      issuer={getMcpIssuer()}
      request={{ ...request, scopes }}
      scopeLabels={{
        [MCP_READ_SCOPE]: "Find your SYMDash servers, channels, and public member handles, and read messages you can already access.",
        [MCP_WRITE_SCOPE]: "Post messages in channels where your SYMDash account has permission. Your connected OpenAI app asks before sending.",
        [MCP_APP_SCOPE]: "Open the full SYMDash workspace inside ChatGPT, using your account permissions. This allows the embedded client to use the same features available to you on SYMDash.",
      }}
    />
  );
}
