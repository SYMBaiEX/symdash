import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import { getMcpIssuer } from "@/lib/mcp/oauth";
import { createMcpServer, type McpIdentity } from "@/lib/mcp/server";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function resolveIdentity(request: Request): Promise<McpIdentity> {
  const authorization = request.headers.get("authorization") ?? "";
  const match = /^Bearer ([A-Za-z0-9_-]{40,128})$/.exec(authorization);
  if (!match) return null;
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!convexUrl) throw new Error("MCP resource server is not configured");
  const client = new ConvexHttpClient(convexUrl);
  const session = await client.query(api.mcpOAuth.lookupAccessToken, {
    accessToken: match[1],
    resource: getMcpIssuer(),
  });
  if (!session) return null;
  return { userId: session.userId, scopes: session.scopes };
}

function challengeResponse() {
  const issuer = getMcpIssuer();
  return new Response("Authentication required", {
    status: 401,
    headers: {
      "Cache-Control": "no-store",
      "WWW-Authenticate": `Bearer resource_metadata="${issuer}/.well-known/oauth-protected-resource"`,
    },
  });
}

async function handle(request: Request) {
  if (request.method === "GET" && !request.headers.has("authorization")) {
    return challengeResponse();
  }
  let identity: McpIdentity;
  try {
    identity = await resolveIdentity(request);
  } catch {
    return new Response("SYMDash MCP is temporarily unavailable", {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  }
  if (request.method === "GET" && !identity) return challengeResponse();
  // The app is stateless and needs no server-initiated event stream. Tool
  // requests use POST; an authenticated GET is a valid optional SSE probe.
  if (request.method === "GET") {
    return new Response("Server-initiated streams are not supported", {
      status: 405,
      headers: { Allow: "POST", "Cache-Control": "no-store" },
    });
  }

  const server = createMcpServer(identity);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
    maxRequestBodySize: 1_048_576,
  });
  await server.connect(transport);
  try {
    return await transport.handleRequest(request);
  } finally {
    await server.close();
    await transport.close();
  }
}

export const GET = handle;
export const POST = handle;
export const DELETE = handle;
