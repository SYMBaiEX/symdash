import type { AuthConfig } from "convex/server";

const providers: AuthConfig["providers"] = [
  {
    domain: process.env.CONVEX_SITE_URL!,
    applicationID: "convex",
  },
];

// SITE_URL is already required by the Convex deployment and serves as the
// stable issuer for this additional server-minted JWT provider.
const mcpIssuer = process.env.SITE_URL;
if (mcpIssuer) {
  providers.push({
    type: "customJwt",
    issuer: new URL(mcpIssuer).origin,
    applicationID: "convex",
    algorithm: "RS256",
    jwks: `${new URL(mcpIssuer).origin}/.well-known/jwks.json`,
  });
}

export default { providers } satisfies AuthConfig;
