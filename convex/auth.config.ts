// Convex Auth is the canonical provider. The WorkOS custom JWT entry remains
// temporarily during the cutover so currently open sessions do not break before
// the web and desktop clients have shipped the new login flow.
const workosClientId = process.env.WORKOS_CLIENT_ID;

const authConfig = {
  providers: [
    {
      domain: process.env.CONVEX_SITE_URL,
      applicationID: "convex",
    },
    ...(workosClientId
      ? [{
          type: "customJwt" as const,
          applicationID: null,
          issuer: `https://api.workos.com/user_management/${workosClientId}`,
          jwks: `https://api.workos.com/sso/jwks/${workosClientId}`,
          algorithm: "RS256" as const,
        }]
      : []),
  ],
};

export default authConfig;
