# WorkOS AuthKit

WorkOS is an optional web sign-in provider for SYMDash. AuthKit authenticates
the browser session; SYMDash then verifies the WorkOS access token and creates
a normal Convex Auth session. This preserves existing SYMDash user IDs and
workspace data, along with password and Google sign-in and native app flows.

## WorkOS application settings

In the WorkOS dashboard, configure each environment with:

- **Redirect URI:** `http://localhost:3000/auth/callback` for local development
  and `https://symdash.com/auth/callback` for production. Add preview callback
  URLs only when that preview needs WorkOS sign-in.
- **Sign-out redirect URI:** the matching site root, such as
  `http://localhost:3000/` or `https://symdash.com/`.
- **Email verification:** require verified email addresses for AuthKit users.

Keep test and production WorkOS applications and API keys separate.

## Environment variables

For local development, put these values in the ignored `.env.local` file:

| Variable | Where it is used |
| --- | --- |
| `WORKOS_CLIENT_ID` | Next.js AuthKit and the Convex access-token audience check |
| `WORKOS_API_KEY` | Next.js AuthKit and Convex user-profile verification |
| `WORKOS_COOKIE_PASSWORD` | Next.js encrypted AuthKit session cookie; use at least 32 characters |
| `NEXT_PUBLIC_WORKOS_REDIRECT_URI` | Exact callback URL registered in WorkOS |

Set `WORKOS_CLIENT_ID` and `WORKOS_API_KEY` on the matching Convex development
deployment as well. For production, set the same variable names with the
production WorkOS credentials in both the production Convex deployment and
Vercel. Set `WORKOS_COOKIE_PASSWORD` and `NEXT_PUBLIC_WORKOS_REDIRECT_URI` in
Vercel too. Never use a production Convex deployment for local credentials.

The WorkOS button appears on the web sign-in and sign-up screens only when all
four Next.js variables are present. Native desktop and iOS sign-in continue to
use the existing Convex Auth providers.

## Account linking and access

SYMDash validates the WorkOS token signature, expiry, issuer, and client
audience using WorkOS's client-specific JWKS. It then asks WorkOS for the user
record and requires `email_verified: true`. A matching verified SYMDash email
links to its existing user ID. New users follow the existing sign-up lock and
administrator invitation rules. The private `workosIdentities` table stores
the WorkOS-to-SYMDash ID mapping; public profiles do not expose the WorkOS ID.

WorkOS sign-out ends both the Convex Auth session and the AuthKit session. The
WorkOS sign-out redirect URI must be registered for the dashboard redirect to
complete.
