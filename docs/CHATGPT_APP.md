# SYMDash in ChatGPT

SYMDash exposes a stateless Streamable HTTP MCP server at `/api/mcp`. ChatGPT's
global and thread entrypoints load the existing SYMDash client inside the
sidebar app, so members can navigate and use the workspace without leaving
ChatGPT. The embedded frame gets a one-use handoff code and a 15-minute,
user-scoped Convex token; the MCP connection renews that token while the app is
open. Normal SYMDash pages keep their existing `X-Frame-Options: SAMEORIGIN`
protection. The iframe exception requires a partitioned ChatGPT cookie and a
restricted `frame-ancestors` policy.

The MCP App shell uses `@modelcontextprotocol/ext-apps` for the standard
`ui/initialize` lifecycle and server-tool calls. Its browser bundle is built
from `lib/mcp/app-client.ts` before dev and production builds. The resource
allows that same-origin bundle and the existing first-party client through
separate `resourceDomains` and `frameDomains` entries; the inner client remains
the normal SYMDash product UI with its existing routes and Convex permissions.
Vercel uses the source-controlled `buildCommand` in `vercel.json`, which runs
`pnpm run build:vercel` so the app bundle, service-worker stamp, and conditional
Convex deployment run together for each production build.

## Status and external prerequisites

The OAuth server, MCP tools, per-user Convex authorization bridge, and connected
app revocation controls are implemented in this repository. A production
connection still needs a deployed HTTPS origin, the environment below, and a
ChatGPT developer-mode connection test.

Sign in with ChatGPT identity and ChatGPT-plan inference are separate OpenAI
approvals and are not enabled here. Symdash is a hosted private app and this
repository has no open-source license, so request private-app access from
OpenAI before adding either provider. Until that is approved and a user opts in,
SYMDash continues to use its configured AI Gateway or server BYOK provider. This
MCP connection does not read ChatGPT conversation history, does not infer a
ChatGPT identity from email, and does not switch inference billing.

Discord account linking is deferred. A later implementation must use Discord's
bot installation flow for channel content; user OAuth alone cannot read server
messages.

## OAuth and permissions

The authorization server publishes:

- `/.well-known/oauth-protected-resource`
- `/.well-known/oauth-authorization-server`
- `/.well-known/jwks.json`

It accepts ChatGPT's published stable Client ID Metadata Document and callback,
as well as ChatGPT's callback-specific client and redirect URI pair. It also
accepts Codex's stable and callback-specific client documents with loopback
redirects. For Codex, it verifies the registered loopback host and callback
path, binds callback IDs when present, and allows the ephemeral port selected
by Codex when its published client document lists the same URI without a port.
The server fetches the HTTPS client metadata from `chatgpt.com`, disallows
redirects, and requires its published callback to match the request. The
authorization request uses OAuth 2.1 authorization code with PKCE S256 and the
exact site origin as `resource`. Authorization codes expire in ten minutes and
are single-use.
Access tokens expire after one hour. Refresh tokens rotate on use and expire
after 30 days; reuse of a rotated refresh token revokes the connection. Token
values are stored in Convex as SHA-256 hashes.

The sidebar shell can be discovered without a SYMDash login. The first
`create_embed_session` app call requires the `symdash:app` scope, which links
the current ChatGPT connection to the signed-in SYMDash account. The hosted
consent page reuses an existing browser session when available. ChatGPT's
server-side MCP requests cannot use the web app's browser cookie, so the
embedded first-party client receives its own short-lived token through a
single-use, 60-second code exchange. The short-lived Convex token stays in
memory and renews through the connected app; the raw ChatGPT bearer token
never enters the browser app.

| Scope | Tools | Effect |
| --- | --- | --- |
| `symdash:read` | `get_profile`, `search_members`, `list_servers`, `list_channels`, `read_channel`, `search_messages` | Find public handles and read only servers, channels, and messages available to the signed-in SYMDash member |
| `symdash:write` | `post_message` | Post as that SYMDash member, subject to existing channel access, moderation, timeout, announcement, and slowmode checks |
| `symdash:app` | `create_embed_session` | Open the full first-party SYMDash app in ChatGPT. App actions run under the member's existing SYMDash permissions; the MCP read and post tools still require their own scopes. |

ChatGPT is told to confirm the exact channel and message before calling
`post_message`, and the tool is marked destructive so the host can show its
write confirmation. The underlying SYMDash mutation still performs all normal
membership and channel checks. Users can revoke a connection from **Settings →
Connected apps**.

The MCP resource server never forwards the ChatGPT bearer token to Convex. It
looks up the token in Convex, then mints a two-minute, audience-scoped RS256 JWT
for the associated SYMDash user. Existing Convex functions continue to perform
their normal per-user authorization checks for every tool call.

## Deployment configuration

Set `MCP_OAUTH_ISSUER` in Vercel to the same HTTPS origin as the existing
Convex `SITE_URL`, for example `https://symdash.com`. It must be an origin
without a path. The Convex JWT provider uses `SITE_URL` as its issuer.
Configure `MCP_CONVEX_JWT_PRIVATE_JWK` as a server-only Vercel variable; do not
put it in a `NEXT_PUBLIC_` variable or in Convex. Convex reads the public key
from `/.well-known/jwks.json`.

Generate an RSA JWK locally with the installed `jose` package, then store its
single-line JSON securely in Vercel:

```bash
node --input-type=module -e 'import { generateKeyPair, exportJWK } from "jose"; import { randomUUID } from "node:crypto"; const { privateKey } = await generateKeyPair("RS256", { modulusLength: 2048 }); const jwk = await exportJWK(privateKey); jwk.kid = randomUUID(); jwk.alg = "RS256"; jwk.use = "sig"; console.log(JSON.stringify(jwk));'
```

Keep the private key out of shell history, source control, logs, and the Convex
environment. Configure the issuer before deploying `convex/auth.config.ts` so
Convex registers the MCP JWT issuer and its public JWKS URL.

## Developer-mode verification

1. Deploy the Next.js app and Convex functions with the same issuer. The
   checked-in `vercel.json` selects `pnpm run build:vercel`; it emits
   `/symdash-mcp-app.js`, stamps the service worker, and deploys Convex when
   `CONVEX_DEPLOY_KEY` is configured.
2. Check the three discovery URLs above and confirm the issuer and resource use
   exactly the deployed origin.
3. In ChatGPT developer mode, add `https://<origin>/api/mcp` as the MCP server;
   no SYMDash sign-in is needed to create the connection.
4. Grant `symdash:app` to open the embedded workspace, then grant read access
   and test profile, handle search, server, channel,
   message-read, and message-search tools. Verify duplicate display names
   remain distinguishable by unique handles.
5. Grant write access when prompted, confirm ChatGPT's pre-send prompt, and post
   only to a channel the linked member can access.
6. Navigate the embedded SYMDash client through the command center, a server,
   chat, and settings. Check a non-member server and role-gated channel; both
   must return no data.
7. Revoke the connection in SYMDash settings and confirm the old MCP token
   fails.
8. Test expired authorization codes, incorrect PKCE verifiers, expired/replayed
   refresh tokens, and duplicate display names with distinct profile ids and
   handles.
9. Request OpenAI private-app review before enabling or advertising identity
   sign-in or ChatGPT-plan inference.

The sidebar UI embeds the SYMDash origin as a nested frame. OpenAI's UI
submission review asks for a justification when an app frames its own existing
product interface; include that explanation in the plugin review materials.
