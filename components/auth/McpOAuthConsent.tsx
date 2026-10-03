"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { useConvexAuth } from "@convex-dev/auth/react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { MCP_READ_SCOPE, MCP_WRITE_SCOPE } from "@/lib/mcp/scopes";

type OAuthRequest = {
  clientId: string;
  redirectUri: string;
  resource: string;
  state: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  scope: string;
  scopes: string[];
};

export function McpOAuthConsent({
  issuer,
  request,
  scopeLabels,
}: {
  issuer: string;
  request: OAuthRequest;
  scopeLabels: Record<string, string>;
}) {
  const clientName = request.clientId.includes("/oauth/codex/") ? "Codex" : "ChatGPT";
  const { isAuthenticated, isLoading } = useConvexAuth();
  const viewer = useQuery(api.users.viewer, isAuthenticated ? {} : "skip");
  const createCode = useMutation(api.mcpOAuth.createAuthorizationCode);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signInPath = `/signin?redirectTo=${encodeURIComponent(
    `/oauth/authorize?${new URLSearchParams({
      client_id: request.clientId,
      redirect_uri: request.redirectUri,
      resource: request.resource,
      state: request.state,
      code_challenge: request.codeChallenge,
      code_challenge_method: request.codeChallengeMethod,
      scope: request.scopes.join(" "),
    }).toString()}`,
  )}`;

  function redirectBack(errorCode?: string, code?: string) {
    const callback = new URL(request.redirectUri);
    if (code) callback.searchParams.set("code", code);
    if (errorCode) callback.searchParams.set("error", errorCode);
    callback.searchParams.set("state", request.state);
    callback.searchParams.set("iss", issuer);
    window.location.assign(callback.toString());
  }

  async function allow() {
    setPending(true);
    setError(null);
    try {
      const code = await createCode({
        clientId: request.clientId,
        redirectUri: request.redirectUri,
        resource: request.resource,
        scopes: request.scopes as (typeof MCP_READ_SCOPE | typeof MCP_WRITE_SCOPE)[],
        codeChallenge: request.codeChallenge,
      });
      redirectBack(undefined, code);
    } catch {
      setError("SYMDash couldn’t create this connection. Refresh the request and try again.");
      setPending(false);
    }
  }

  if (isLoading || (isAuthenticated && viewer === undefined)) {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-xl items-center px-5 py-16">
        <p className="text-sm text-muted-foreground">Loading your SYMDash account…</p>
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-xl items-center px-5 py-12">
      <section className="w-full rounded-3xl border border-border/70 bg-card/80 p-6 shadow-2xl backdrop-blur-xl sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">SYMDash connection</p>
        <h1 className="mt-3 font-heading text-2xl font-semibold">Connect {clientName} to SYMDash</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">{clientName} will use your existing SYMDash account. It won’t get access to servers or channels your account can’t access.</p>

        {isAuthenticated ? (
          <div className="mt-6 rounded-2xl border border-border/70 bg-background/60 px-4 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">Signed in as</p>
            <p className="mt-1 truncate text-sm font-medium">{viewer?.profile?.displayName ?? viewer?.email ?? "Your SYMDash account"}</p>
            {viewer?.profile?.username ? <p className="mt-0.5 text-xs text-muted-foreground">@{viewer.profile.username}</p> : null}
          </div>
        ) : null}

        <div className="mt-6 space-y-3">
          <h2 className="text-sm font-semibold">Requested access</h2>
          <ul className="space-y-3">
            {request.scopes.map((scope) => (
              <li key={scope} className="flex gap-3 rounded-2xl border border-border/60 bg-background/50 px-4 py-3">
                <span aria-hidden className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs text-primary">✓</span>
                <span className="text-sm leading-6">{scopeLabels[scope] ?? scope}</span>
              </li>
            ))}
          </ul>
          {request.scopes.includes(MCP_WRITE_SCOPE) ? (
            <p className="rounded-xl border border-amber-500/20 bg-amber-500/5 px-3 py-2.5 text-xs leading-5 text-muted-foreground">Messages are sent as your SYMDash account and still follow each channel’s membership, role, moderation, and slowmode rules. {clientName} asks you before sending a message.</p>
          ) : null}
        </div>

        {error ? <p role="alert" className="mt-4 text-sm text-destructive">{error}</p> : null}

        {isAuthenticated ? (
          <div className="mt-7 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" disabled={pending} onClick={() => redirectBack("access_denied")}>
              Deny
            </Button>
            <Button type="button" disabled={pending} onClick={() => void allow()}>
              {pending ? "Connecting…" : "Allow access"}
            </Button>
          </div>
        ) : (
          <div className="mt-7 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => redirectBack("access_denied")}>Cancel</Button>
            <Button asChild><Link href={signInPath}>Sign in to SYMDash</Link></Button>
          </div>
        )}
        <p className="mt-5 text-center text-xs text-muted-foreground">You can revoke this connection any time in SYMDash settings.</p>
      </section>
    </main>
  );
}
