# SYMDash in ChatGPT

SYMDash exposes a stateless Streamable HTTP MCP server at `/api/mcp`. Its
ChatGPT global and thread entrypoints open the live SYMDash website. The MCP App
is a small bootstrap frame; the full deployed
`https://symdash.com/command-center` site runs inside a first-party iframe with
its normal navigation, pages, components, and styles. Website deployments appear
in the plugin automatically; there is no separate community UI to keep in sync.

The bootstrap uses `@modelcontextprotocol/ext-apps` for the `ui/initialize`
lifecycle and server-tool calls. It requests the app-only
`create_embed_session` tool, receives a one-use handoff code in tool metadata,
and opens the website with that code in the URL fragment. The website removes
the fragment immediately, redeems the code through its same-origin API, and
uses a short-lived user-scoped Convex token. The token is not sent to ChatGPT's
model or placed in a query parameter. Renewal uses a source-checked
`postMessage` handoff. A partitioned marker cookie and route-specific
`frame-ancestors` headers allow the site to render inside ChatGPT while keeping
ordinary pages protected from framing.

The MCP App resource uses the stable contract URI
`ui://symdash/workspace-v4`; its small bootstrap bundle has a revisioned asset
URL and a `/current/` endpoint with `no-store`. The server also serves the older
`workspace-v2`, `workspace-v3`, and hash-shaped resource URIs as compatibility
aliases. Bump the `workspace-vN` contract version for incompatible bootstrap
or bridge changes, and retain aliases for existing registrations. The resource
CSP allows the deployed SYMDash origin as its only nested frame and script
origin. OpenAI requires an iframe justification during plugin review; SYMDash
and the MCP server share the same registrable domain. See the [OpenAI iframe
policy](https://developers.openai.com/plugins/app-guidelines#iframes-and-embedded-pages).

Vercel uses the source-controlled `buildCommand` in `vercel.ts`, which runs
`pnpm run build:vercel` for each site deployment. The MCP bootstrap asset is
rebuilt with the site; the website UI itself loads from the deployed SYMDash
origin rather than from a copied plugin bundle.

## Status and external prerequisites

The OAuth server, MCP tools, per-user Convex authorization bridge, embed-session
handoff, and connected-app revocation controls are implemented in this
repository. A production connection still needs a deployed HTTPS origin, the
environment below, and a ChatGPT developer-mode connection test.

Sign in with ChatGPT identity and ChatGPT-plan inference are separate OpenAI
approvals and are not enabled here. SYMDash is a hosted private app and this
repository has no open-source license, so request private-app access from
OpenAI before adding either provider. Until that is approved and a user opts in,
SYMDash continues to use its configured AI Gateway or server BYOK provider. This
MCP connection does not read ChatGPT conversation history, infer a ChatGPT
identity from email, or switch inference billing.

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
are single-use. Access tokens expire after one hour. Refresh tokens rotate on
use and expire after 30 days; reuse of a rotated refresh token revokes the
connection. Token values are stored in Convex as SHA-256 hashes.

The website bootstrap requires `symdash:app` to create a one-use embed code.
That code is redeemed by the first-party site and exchanged for a short-lived,
user-scoped Convex token. This grants the embedded website the access already
available to that signed-in member, subject to existing server-side Convex
checks. The separate MCP tools use `symdash:read` for reading and
`symdash:write` for posting; the posting tool displays its exact channel and
message for confirmation.

| Scope | Tools | Effect |
| --- | --- | --- |
| `symdash:read` | `get_profile`, `search_members`, `list_servers`, `list_channels`, `read_channel`, `search_messages` | Find public handles and read only servers, channels, and messages available to the signed-in SYMDash member |
| `symdash:write` | `post_message` | Post as that SYMDash member, subject to existing channel access, moderation, timeout, announcement, and slowmode checks |
| `symdash:app` | `create_embed_session` | Create a one-use code to open the full first-party website inside the ChatGPT iframe; the code and Convex token are not returned to the model |

ChatGPT is told to confirm the exact channel and message before calling
`post_message`, and the tool is marked destructive so the host can show its
write confirmation. The underlying SYMDash mutation still performs all normal
membership and channel checks. Users can revoke a connection from **Settings →
Connected apps**.

For normal MCP tool calls, the resource server looks up the ChatGPT token in
Convex and mints a two-minute, audience-scoped RS256 JWT for the associated
SYMDash user. The ChatGPT bearer token is never forwarded to Convex. The
embedded website uses its separate short-lived handoff token. Existing Convex
functions continue to perform their normal per-user authorization checks.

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
   checked-in `vercel.ts` selects `pnpm run build:vercel` for each production
   site deployment.
2. Check the discovery URLs above and confirm the issuer and resource use
   exactly the deployed origin.
3. In ChatGPT developer mode, add `https://<origin>/api/mcp` as the MCP server.
4. Grant `symdash:app` when prompted and verify that the complete website opens
   in the iframe, including its normal page navigation. Deploy a website change
   and confirm the iframe shows it from the live site.
5. Grant read access when prompted and test profile, handle search, server,
   channel, message-read, and message-search tools. Verify duplicate display
   names remain distinguishable by unique handles.
6. Grant write access when prompted, confirm ChatGPT's pre-send prompt, and post
   only to a channel the linked member can access.
7. Check a non-member server and role-gated channel; both must return no data.
8. Revoke the connection in SYMDash settings and confirm the old MCP token
   fails.
9. Test expired authorization codes, incorrect PKCE verifiers, expired/replayed
   refresh tokens, and duplicate display names with distinct profile ids and
   handles.
10. Request OpenAI private-app review before enabling or advertising identity
    sign-in or ChatGPT-plan inference.

The complete SYMDash website runs in the nested iframe. The MCP bootstrap only
handles the short-lived session handoff; website routes and UI come from the
deployed SYMDash origin and retain normal server-side and Convex authorization.
