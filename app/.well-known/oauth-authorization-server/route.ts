import { getMcpIssuer, MCP_SCOPES } from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";

export function GET() {
  const issuer = getMcpIssuer();
  return Response.json(
    {
      issuer,
      authorization_endpoint: `${issuer}/api/oauth/authorize`,
      token_endpoint: `${issuer}/api/oauth/token`,
      revocation_endpoint: `${issuer}/api/oauth/revoke`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      token_endpoint_auth_methods_supported: ["none"],
      code_challenge_methods_supported: ["S256"],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
      resource_parameter_supported: true,
      scopes_supported: MCP_SCOPES,
    },
    { headers: { "Cache-Control": "public, max-age=300" } },
  );
}
