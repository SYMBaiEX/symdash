# WorkOS AuthKit

SYMDash owns the browser sign-in and account screens. It calls WorkOS AuthKit's
User Management APIs from same-origin Next.js routes for password sign-in,
account creation, email verification, and password recovery. Google sign-in
uses WorkOS's direct OAuth provider flow with PKCE; users see Google's consent
screen when needed, not WorkOS's hosted sign-in page.

After WorkOS authenticates a user, SYMDash stores the WorkOS session in an
encrypted, HTTP-only cookie and exchanges its access token for a Convex Auth
session. Existing Convex user IDs, workspace data, and permission checks remain
stable. Native desktop and iOS clients continue to use their existing Convex
Auth flow.

## WorkOS application settings

Configure each WorkOS environment with:

- **Email + Password:** enabled.
- **Google OAuth:** enabled if Google sign-in should be offered.
- **Email verification:** enabled; unverified users receive a one-time code
  after entering their credentials.
- **Redirect URI:** the exact callback URL from `NEXT_PUBLIC_WORKOS_REDIRECT_URI`,
  such as `http://localhost:3000/auth/callback` locally or
  `https://symdash.com/auth/callback` in production.
- **Password reset URL:** the matching app's `/reset-password` page, such as
  `https://symdash.com/reset-password`. The page reads the one-time `token`
  from the URL and submits the new password to WorkOS.
- **Sign-out redirect URI:** the matching site root.

Leave WorkOS's default transactional email delivery enabled. Its verification
email contains the code entered on SYMDash, and its reset email returns the
user to SYMDash's own reset screen. No WorkOS-hosted sign-in page, custom
WorkOS domain, or WorkOS branding setup is needed.

Keep test and production WorkOS applications and API keys separate.

## Environment variables

For local development, put these values in the ignored `.env.local` file:

| Variable | Where it is used |
| --- | --- |
| `WORKOS_CLIENT_ID` | Next.js AuthKit session handling and Convex access-token audience validation |
| `WORKOS_API_KEY` | Server-only WorkOS API access and Convex user-profile verification |
| `WORKOS_COOKIE_PASSWORD` | AuthKit's encrypted HTTP-only session cookie; use at least 32 characters |
| `NEXT_PUBLIC_WORKOS_REDIRECT_URI` | Exact WorkOS Google OAuth callback registered in the dashboard |

Set `WORKOS_CLIENT_ID` and `WORKOS_API_KEY` on the matching Convex development
deployment as well. For production, set the same variable names with the
production WorkOS credentials in both the production Convex deployment and
Vercel. Set `WORKOS_COOKIE_PASSWORD` and `NEXT_PUBLIC_WORKOS_REDIRECT_URI` in
Vercel too. Never use a production Convex deployment for local credentials.

Password sign-in and account creation use the local SYMDash UI. If the base
WorkOS configuration is missing, browser sign-in fails closed. Native desktop
and iOS sign-in continue to use the existing Convex Auth providers.

## Account linking and access

SYMDash validates the WorkOS token signature, expiry, issuer, and client
audience using WorkOS's client-specific JWKS. It then asks WorkOS for the user
record and requires `email_verified: true`. A matching verified SYMDash email
links to its existing user ID. New users follow the Convex sign-up lock and
administrator invitation rules. The private `workosIdentities` table stores
the WorkOS-to-SYMDash ID mapping; public profiles do not expose the WorkOS ID.

Password and verification requests are same-origin JSON posts handled only on
the server, where the WorkOS API key stays private. Successful WorkOS sessions
are exchanged for the same Convex Auth session used by the rest of the app.
WorkOS sign-out ends both the Convex Auth session and the WorkOS session.

## Email delivery and native sign-in

WorkOS sends browser verification codes and password reset emails through its
configured AuthKit email delivery. The WorkOS dashboard's password reset URL
must point to SYMDash's `/reset-password` route for the reset flow to stay in
the app.

The legacy Convex password flow used by native clients sends verification and
reset codes through `RESEND_API_KEY`. Resend's testing mode only delivers to a
verified test address; production delivery requires a verified sending domain
and a matching `INVITE_FROM_EMAIL`.
