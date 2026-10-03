"use client";

/**
 * AccountSection — the viewer's sign-in identity + the session danger zone.
 * Reads api.users.viewer for the email + admin flag; the only mutation is the
 * auth sign-out, which on success replaces to "/".
 */

import { useTransition } from "react";
import { useQuery } from "convex/react";
import { useSymdashSignOut } from "@/components/auth/useSymdashSignOut";
import { api } from "@/convex/_generated/api";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import * as Lucide from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  SettingsCard,
  SettingsCardHead,
  SettingsCardBody,
  SettingsPill,
} from "./primitives";

export function AccountSection() {
  const viewer = useQuery(api.users.viewer);
  const signOut = useSymdashSignOut();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  function handleSignOut() {
    startTransition(async () => {
      try {
        await signOut();
        router.replace("/");
      } catch {
        toast.error("Sign out failed");
      }
    });
  }

  return (
    <>
      {/* Identity summary. */}
      <SettingsCard>
        <SettingsCardHead
          icon={Lucide.IdCard}
          title="Account"
          description="Your sign-in identity"
        />
        <SettingsCardBody>
          {viewer === undefined ? (
            <div role="status" aria-busy="true">
              <span className="sr-only">Loading account…</span>
              <Skeleton className="h-14 w-full rounded-xl" />
            </div>
          ) : (
            <div className="glass-inset flex items-center justify-between gap-3 rounded-xl px-4 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <span
                  aria-hidden
                  className="flex size-8 shrink-0 items-center justify-center rounded-xl border border-primary/25 bg-primary/15 text-primary"
                >
                  <Lucide.Mail className="size-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                    Signed in as
                  </p>
                  <p className="truncate text-sm font-medium text-foreground">
                    {viewer?.email ?? "Unknown account"}
                  </p>
                </div>
              </div>
              {viewer?.isAdmin ? (
                <SettingsPill className="shrink-0">Admin</SettingsPill>
              ) : null}
            </div>
          )}

          <div className="mt-3">
            <div className="glass-inset flex items-start gap-3 rounded-xl px-4 py-3.5">
              <span
                aria-hidden
                className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-muted/40 text-muted-foreground ring-1 ring-border/40"
              >
                <Lucide.KeyRound className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">
                  Password &amp; sign-in providers
                </p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Use the sign-in providers enabled for this deployment.
                  Password reset remains available from the sign-in screen.
                </p>
              </div>
            </div>
          </div>
        </SettingsCardBody>
      </SettingsCard>

      {/* Danger zone — sign out. */}
      <SettingsCard>
        <SettingsCardHead
          icon={Lucide.LogOut}
          title="Session"
          description="End your session"
          tone="destructive"
        />
        <SettingsCardBody>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground">Sign out</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                End your current session and return to the landing page.
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={handleSignOut}
              disabled={isPending}
              aria-busy={isPending}
              aria-label="Sign out of SYMDash"
              className="h-11 shrink-0 gap-2 rounded-xl border-destructive/30 px-4 text-destructive hover:border-destructive/50 hover:bg-destructive/10 hover:text-destructive sm:h-9"
            >
              {isPending ? (
                <Lucide.Loader2 className="size-4 animate-spin" aria-hidden />
              ) : (
                <Lucide.LogOut className="size-4" aria-hidden />
              )}
              {isPending ? "Signing out…" : "Sign out"}
            </Button>
          </div>
        </SettingsCardBody>
      </SettingsCard>
    </>
  );
}

export default AccountSection;
