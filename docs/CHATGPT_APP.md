# SYMDash in ChatGPT

SYMDash exposes a stateless Streamable HTTP MCP endpoint at `/api/mcp`. Its
only tool, `open_symdash`, opens the full first-party SYMDash website as a
ChatGPT MCP App. The website itself runs in a nested iframe, so its existing
routes, pages, authentication screens, Convex client, and permission checks
remain the source of truth.

The MCP endpoint is unauthenticated and returns no member, server, channel, or
message data. ChatGPT does not receive a SYMDash access token, password, or
conversation history. A member signs in through SYMDash's own UI inside the
website frame. WorkOS verifies the credentials server-side, then SYMDash
establishes its normal Convex Auth session and stable user mapping.

## Browser session isolation

The embedded page uses a host-only `Secure; SameSite=None; Partitioned` marker
cookie to identify the framed browser context. WorkOS and Convex Auth cookies
are partitioned by the browser under ChatGPT's top-level site. They remain
SYMDash credentials: ChatGPT cannot read or use them, and no bearer token is
issued to the MCP host. The marker cookie carries no identity or permission.

The first `/command-center?mcp_embed=1` response sets the marker and allows the
ChatGPT/OpenAI frame origins in `frame-ancestors`. Later first-party website
routes use the marker for the same narrowly scoped frame policy. Normal
first-party navigation, authentication, and server-side Convex authorization
continue to work as in the standalone site.

The website is bootstrapped by a small MCP App resource using
`@modelcontextprotocol/ext-apps` and its standard `ui/initialize` lifecycle.
The MCP resource declares the SYMDash site as its only script, image, and
nested-frame origin. Its stable resource URI is `ui://symdash/website-v5`;
older `workspace-v2`, `workspace-v3`, `workspace-v4`, and hash-shaped resource
IDs remain compatibility aliases.

## Retired ChatGPT OAuth bridge

The prior OAuth authorization server, `symdash:app` scope, per-user MCP data
tools, embed-code exchange, and ChatGPT-issued Convex JWT bridge have been
removed. No MCP-facing OAuth discovery, authorization, token, revoke, or JWKS
endpoint is served. SYMDash's existing WorkOS callback remains for its own
optional Google sign-in. Old hashed MCP grant records are no longer accepted
and remain in Convex only for bounded expiry cleanup; the MCP server has no
code path that reads them or authorizes a user from them.

The sole MCP tool is read-only and has no user arguments:

| Tool | Authentication | Effect |
| --- | --- | --- |
| `open_symdash` | None | Render the SYMDash website in the ChatGPT app frame |

The website UI handles all account reads and writes under the member's existing
authorization. ChatGPT tool calls cannot post messages or query private
workspace data.

## Deployment and verification

Vercel uses the source-controlled `buildCommand` in `vercel.ts`, which runs
`pnpm run build:vercel`. That command builds the MCP App's browser bundle before
the Next.js deployment.

For a fresh ChatGPT connection, configure the MCP server as **No authentication**
at `https://symdash.com/api/mcp`. Existing ChatGPT connections may retain their
old OAuth configuration until removed and re-added. Then open SYMDash from the
global sidebar or a conversation, verify the first-party sign-in page appears
inside the frame, sign in on SYMDash, and navigate the normal workspace routes.

`OPENAI_APPS_CHALLENGE` is only needed while verifying a directory listing
domain. It is unrelated to login and does not grant access to member data.

Sign-in with ChatGPT identity and ChatGPT-plan inference are separate OpenAI
approvals and are not enabled. SYMDash continues using its configured AI
Gateway or server-side BYOK provider. Discord account linking is also deferred.
