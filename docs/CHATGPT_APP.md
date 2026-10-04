# SYMDash in ChatGPT

SYMDash exposes a stateless Streamable HTTP MCP server at `/api/mcp`. ChatGPT
can open the branded SYMDash sidebar app, launch the existing first-party web
client from it, and use member-scoped tools from a conversation. The web app
keeps its existing `X-Frame-Options: SAMEORIGIN` protection; it opens as a
normal SYMDash page outside the embedded sidebar surface.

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

Adding the ChatGPT app does not require a SYMDash login. `open_symdash` works
without account linking and opens the first-party SYMDash client, where users
can sign in with WorkOS or another enabled provider. Member-scoped tools offer
optional OAuth: ChatGPT can list and install the app anonymously, then ask the
user to link SYMDash the first time a protected tool is used. The sign-in and
consent page is hosted by SYMDash and reuses an existing browser session when
available. ChatGPT's server-side MCP requests cannot use the web app's browser
cookie, so private member data and write actions still need a one-time
permission grant to the MCP connection.

| Scope | Tools | Effect |
| --- | --- | --- |
| `symdash:read` | `get_profile`, `search_members`, `list_servers`, `list_channels`, `read_channel`, `search_messages` | Find public handles and read only servers, channels, and messages available to the signed-in SYMDash member |
| `symdash:write` | `post_message` | Post as that SYMDash member, subject to existing channel access, moderation, timeout, announcement, and slowmode checks |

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

1. Deploy the Next.js app and Convex functions with the same issuer.
2. Check the three discovery URLs above and confirm the issuer and resource use
   exactly the deployed origin.
3. In ChatGPT developer mode, add `https://<origin>/api/mcp` as the MCP server;
   no SYMDash sign-in is needed to create the connection.
4. Open SYMDash from ChatGPT's global app entrypoint and sign in to SYMDash.
   The first request to a member-scoped tool then opens SYMDash's OAuth consent
   page and should recognize the signed-in account.
5. Grant read access and test profile, handle search, server, channel,
   message-read, and message-search tools. Verify duplicate display names
   remain distinguishable by unique handles.
6. Grant write access when prompted, confirm ChatGPT's pre-send prompt, and post
   only to a channel the linked member can access.
7. Check a non-member server and role-gated channel; both must return no data.
   Revoke the connection in SYMDash settings and confirm the old token fails.
8. Test expired authorization codes, incorrect PKCE verifiers, expired/replayed
   refresh tokens, and duplicate display names with distinct profile ids and
   handles.
9. Request OpenAI private-app review before enabling or advertising identity
   sign-in or ChatGPT-plan inference.
