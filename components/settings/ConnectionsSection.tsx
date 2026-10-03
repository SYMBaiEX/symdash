"use client";

import { useTransition } from "react";
import { useMutation, useQuery } from "convex/react";
import * as Lucide from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  SettingsCard,
  SettingsCardBody,
  SettingsCardHead,
  SettingsPill,
} from "./primitives";

export function ConnectionsSection() {
  const sessions = useQuery(api.mcpOAuth.listSessions);
  const revoke = useMutation(api.mcpOAuth.revokeSession);
  const [pending, startTransition] = useTransition();

  function revokeConnection(sessionId: Id<"mcpOAuthSessions">) {
    startTransition(async () => {
      try {
        const result = await revoke({ sessionId });
        if (result.revoked) toast.success("ChatGPT connection revoked");
        else toast.message("This connection is already revoked");
      } catch {
        toast.error("Could not revoke this connection");
      }
    });
  }

  return (
    <SettingsCard>
      <SettingsCardHead
        icon={Lucide.PlugZap}
        title="Connected apps"
        description="Apps using your SYMDash account"
      />
      <SettingsCardBody>
        {sessions === undefined ? (
          <div role="status" aria-busy="true">
            <span className="sr-only">Loading connected apps…</span>
            <Skeleton className="h-16 w-full rounded-xl" />
          </div>
        ) : sessions.length === 0 ? (
          <div className="glass-inset rounded-xl px-4 py-4">
            <p className="text-sm font-medium">No connected apps</p>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">When you connect SYMDash from ChatGPT, you can review its access here.</p>
          </div>
        ) : (
          <ul className="space-y-3">
            {sessions.map((session) => (
              <li key={session.id} className="glass-inset flex flex-col gap-3 rounded-xl px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                  <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-xl border border-primary/25 bg-primary/15 text-primary">
                    <Lucide.Bot className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium">ChatGPT</p>
                      <SettingsPill>Connected</SettingsPill>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">Connected {new Date(session.connectedAt).toLocaleDateString()}</p>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">
                      {session.scopes.includes("symdash:write") ? "Read channels and post messages" : "Read accessible servers, channels, and messages"}
                    </p>
                  </div>
                </div>
                <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => revokeConnection(session.id)}>
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        )}
      </SettingsCardBody>
    </SettingsCard>
  );
}
