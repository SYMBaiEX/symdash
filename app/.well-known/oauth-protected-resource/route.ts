import { getMcpIssuer, MCP_SCOPES } from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";

export function GET() {
  const issuer = getMcpIssuer();
  return Response.json(
    {
      resource: issuer,
      authorization_servers: [issuer],
      scopes_supported: MCP_SCOPES,
      resource_documentation: `${issuer}/docs/chatgpt-app`,
      resource_policy_uri: `${issuer}/privacy`,
      resource_tos_uri: `${issuer}/terms`,
    },
    { headers: { "Cache-Control": "public, max-age=300" } },
  );
}
