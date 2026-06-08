// Convex accepts tokens from BOTH providers during the WorkOS migration:
//  1. Legacy Convex Auth (existing sessions keep validating — no hard cutover).
//  2. WorkOS AuthKit access tokens (validated as a custom JWT against WorkOS's
//     JWKS). WorkOS access tokens carry `sub`/`sid` but no `aud`, so we use the
//     `customJwt` provider with `applicationID: null` to skip the audience check.
//     Issuer + JWKS are derived from the WorkOS client id.
const workosClientId = process.env.WORKOS_CLIENT_ID;

const authConfig = {
  providers: [
    {
      domain: process.env.CONVEX_SITE_URL,
      applicationID: "convex",
    },
    ...(workosClientId
      ? [
          {
            type: "customJwt" as const,
            applicationID: null,
            issuer: `https://api.workos.com/user_management/${workosClientId}`,
            jwks: `https://api.workos.com/sso/jwks/${workosClientId}`,
            algorithm: "RS256" as const,
          },
        ]
      : []),
  ],
};

export default authConfig;
