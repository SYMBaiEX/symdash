// WorkOS AuthKit is the sole auth provider. Convex validates the WorkOS access
// token as a custom JWT against WorkOS's JWKS. WorkOS access tokens carry
// `sub`/`sid` but no `aud`, so `applicationID: null` skips the audience check.
// Issuer + JWKS are derived from the WorkOS client id.
const workosClientId = process.env.WORKOS_CLIENT_ID;

const authConfig = {
  providers: workosClientId
    ? [
        {
          type: "customJwt" as const,
          applicationID: null,
          issuer: `https://api.workos.com/user_management/${workosClientId}`,
          jwks: `https://api.workos.com/sso/jwks/${workosClientId}`,
          algorithm: "RS256" as const,
        },
      ]
    : [],
};

export default authConfig;
