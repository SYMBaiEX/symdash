"use client";

/**
 * /invite/[code] — the Discord-style "Join Server" landing.
 *
 * Reads the PUBLIC, resilient `api.invites.getInviteByCode` preview to show the
 * server name + inviter, then offers a big "Join Server" button that calls
 * `api.invites.acceptInvite` and routes into the company. Handles the full
 * matrix: loading, invalid/expired/full, signed-out (prompt to sign in), and
 * already-a-member.
 *
 * Note: this route is nested under the authenticated (app) layout, which
 * redirects signed-out visitors. We stash the pending code in localStorage on
 * mount so it survives a round-trip through sign-in.
 *
 * Owned by the Social / Invites feature.
 */

import * as React from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  Authenticated,
  Unauthenticated,
  AuthLoading,
  useQuery,
  useMutation,
} from "convex/react";
import { motion, useReducedMotion } from "motion/react";
import {
  Sparkles,
  Loader2,
  ArrowRight,
  LogIn,
  Ban,
  Clock,
  Users,
  ShieldX,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import { cn } from "@/lib/utils";
import { fadeRise } from "@/lib/motion";
import { useInviteStore } from "@/lib/stores/inviteStore";

/** Shape of `api.invites.getInviteByCode`. */
interface InvitePreview {
  valid: boolean;
  companyName: string | null;
  inviterName: string | null;
  role: "member" | "guest" | null;
  expired: boolean;
  full: boolean;
}

export default function InvitePage() {
  const params = useParams<{ code: string }>();
  const code = typeof params?.code === "string" ? params.code : "";

  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-y-auto p-4 sm:p-8">
      {/* Starlight ambient glow */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 z-0"
        style={{
          background:
            "radial-gradient(ellipse 70% 50% at 50% 0%, hsl(var(--primary)/0.12) 0%, transparent 70%)",
        }}
      />
      <div className="relative z-10 w-full max-w-md">
        <AuthLoading>
          <InviteCardShell>
            <CenteredSpinner label="Checking your session…" />
          </InviteCardShell>
        </AuthLoading>

        <Authenticated>
          <AcceptFlow code={code} />
        </Authenticated>

        <Unauthenticated>
          <SignedOutCard code={code} />
        </Unauthenticated>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// AcceptFlow — signed-in: preview + Join Server.
// ---------------------------------------------------------------------------

function AcceptFlow({ code }: { code: string }) {
  const router = useRouter();
  const preview = useQuery(
    api.invites.getInviteByCode,
    code ? { code } : "skip",
  ) as InvitePreview | undefined;
  const acceptInvite = useMutation(api.invites.acceptInvite);
  const pendingCode = useInviteStore((s) => s.pendingCode);
  const clearPendingCode = useInviteStore((s) => s.clearPendingCode);

  const [joining, setJoining] = React.useState(false);

  const join = React.useCallback(async () => {
    if (joining || !code) return;
    setJoining(true);
    try {
      const res = await acceptInvite({ code });
      clearPendingCode();
      toast.success("Welcome aboard!");
      router.push(`/company/${res.companyId}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("INVITE_EXPIRED")) toast.error("This invite has expired.");
      else if (msg.includes("INVITE_FULL")) toast.error("This invite is full.");
      else if (msg.includes("INVITE_REVOKED")) toast.error("This invite was revoked.");
      else if (msg.includes("INVITE_NOT_FOUND")) toast.error("This invite no longer exists.");
      else toast.error("Couldn't join. Please try again.");
      setJoining(false);
    }
  }, [acceptInvite, code, joining, router, clearPendingCode]);

  // Discord-style auto-join: if this user came here to join (intent stashed
  // while signed out) and just authenticated, accept automatically once the
  // preview confirms the invite is valid — no extra click.
  const autoJoinedRef = React.useRef(false);
  React.useEffect(() => {
    if (
      !autoJoinedRef.current &&
      pendingCode === code &&
      preview?.valid &&
      !joining
    ) {
      autoJoinedRef.current = true;
      void join();
    }
  }, [pendingCode, code, preview?.valid, joining, join]);

  if (!code) return <InvalidCard reason="missing" />;
  if (preview === undefined) {
    return (
      <InviteCardShell>
        <CenteredSpinner label="Loading invite…" />
      </InviteCardShell>
    );
  }

  if (!preview.companyName) return <InvalidCard reason="missing" />;
  if (preview.expired) return <InvalidCard reason="expired" company={preview.companyName} />;
  if (preview.full) return <InvalidCard reason="full" company={preview.companyName} />;
  if (!preview.valid) return <InvalidCard reason="invalid" company={preview.companyName} />;

  const autoJoining = pendingCode === code;

  return (
    <InviteCardShell>
      <ServerCrest name={preview.companyName} />
      <div className="mt-4 text-center">
        <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground/70">
          {preview.inviterName
            ? `${preview.inviterName} invited you to join`
            : "You've been invited to join"}
        </p>
        <h1 className="mt-1 font-heading text-2xl font-semibold text-foreground">
          {preview.companyName}
        </h1>
        {preview.role && (
          <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-primary/12 px-3 py-1 text-xs font-medium capitalize text-primary">
            <Users className="size-3.5" aria-hidden />
            Joining as {preview.role}
          </p>
        )}
      </div>

      <button
        type="button"
        onClick={() => void join()}
        disabled={joining || autoJoining}
        className={cn(
          "mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold transition-all",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
          joining || autoJoining
            ? "cursor-wait bg-muted/50 text-muted-foreground"
            : "bg-primary text-primary-foreground hover:brightness-110",
        )}
        style={
          joining || autoJoining
            ? undefined
            : { boxShadow: "0 0 24px -6px var(--glow)" }
        }
      >
        {joining || autoJoining ? (
          <>
            <Loader2 className="size-4 animate-spin" />
            Joining…
          </>
        ) : (
          <>
            Join Server
            <ArrowRight className="size-4" />
          </>
        )}
      </button>
    </InviteCardShell>
  );
}

// ---------------------------------------------------------------------------
// SignedOutCard — prompt to sign in (preview still public).
// ---------------------------------------------------------------------------

function SignedOutCard({ code }: { code: string }) {
  const preview = useQuery(
    api.invites.getInviteByCode,
    code ? { code } : "skip",
  ) as InvitePreview | undefined;
  const setPendingCode = useInviteStore((s) => s.setPendingCode);

  // Stash intent so the invite auto-accepts after the sign-in round-trip.
  const usable = Boolean(preview?.valid);
  React.useEffect(() => {
    if (code && usable) setPendingCode(code);
  }, [code, usable, setPendingCode]);

  if (!code) return <InvalidCard reason="missing" />;
  if (preview === undefined) {
    return (
      <InviteCardShell>
        <CenteredSpinner label="Loading invite…" />
      </InviteCardShell>
    );
  }
  if (!preview.companyName) return <InvalidCard reason="missing" />;

  const dead = preview.expired || preview.full || !preview.valid;

  return (
    <InviteCardShell>
      <ServerCrest name={preview.companyName} />
      <div className="mt-4 text-center">
        <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground/70">
          {preview.inviterName
            ? `${preview.inviterName} invited you to join`
            : "You've been invited to join"}
        </p>
        <h1 className="mt-1 font-heading text-2xl font-semibold text-foreground">
          {preview.companyName}
        </h1>
      </div>

      {dead ? (
        <p className="mt-5 rounded-xl border border-dashed border-destructive/40 px-4 py-3 text-center text-sm text-destructive">
          {preview.expired
            ? "This invite has expired."
            : preview.full
              ? "This invite has reached its limit."
              : "This invite is no longer valid."}
        </p>
      ) : (
        <>
          <p className="mt-3 text-center text-sm text-muted-foreground">
            Sign in to accept your invite and enter the server.
          </p>
          <Link
            href={`/signin?redirectTo=${encodeURIComponent(`/invite/${code}`)}`}
            className={cn(
              "mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-primary text-sm font-semibold text-primary-foreground transition-all",
              "hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
            )}
            style={{ boxShadow: "0 0 24px -6px var(--glow)" }}
          >
            <LogIn className="size-4" />
            Sign in to join
          </Link>
        </>
      )}
    </InviteCardShell>
  );
}

// ---------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------

function InviteCardShell({ children }: { children: React.ReactNode }) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.div
      variants={reduceMotion ? undefined : fadeRise}
      initial={reduceMotion ? false : "initial"}
      animate={reduceMotion ? false : "animate"}
      className="glass-panel rounded-3xl px-6 py-8 sm:px-8"
    >
      {children}
    </motion.div>
  );
}

/** The glowing first-letter crest for a server. */
function ServerCrest({ name }: { name: string }) {
  return (
    <div className="flex justify-center">
      <span
        aria-hidden
        className="flex size-16 items-center justify-center rounded-2xl bg-primary/12 font-heading text-2xl font-semibold text-primary ring-1 ring-primary/25"
        style={{ boxShadow: "0 0 28px -6px var(--glow)" }}
      >
        {name.charAt(0).toUpperCase()}
      </span>
    </div>
  );
}

function CenteredSpinner({ label }: { label: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-6">
      <Loader2 className="size-6 animate-spin text-primary" />
      <p className="text-sm text-muted-foreground">{label}</p>
    </div>
  );
}

function InvalidCard({
  reason,
  company,
}: {
  reason: "missing" | "expired" | "full" | "invalid";
  company?: string;
}) {
  const config = {
    missing: {
      Icon: ShieldX,
      title: "Invite not found",
      body: "This invite link is invalid or has been deleted.",
    },
    expired: {
      Icon: Clock,
      title: "Invite expired",
      body: company
        ? `Your invite to ${company} has expired. Ask for a fresh link.`
        : "This invite has expired. Ask for a fresh link.",
    },
    full: {
      Icon: Users,
      title: "Invite is full",
      body: company
        ? `The invite to ${company} has reached its limit.`
        : "This invite has reached its use limit.",
    },
    invalid: {
      Icon: Ban,
      title: "Invite unavailable",
      body: "This invite is no longer valid.",
    },
  }[reason];
  const { Icon, title, body } = config;

  return (
    <InviteCardShell>
      <div className="flex flex-col items-center gap-3 text-center">
        <span className="flex size-14 items-center justify-center rounded-2xl bg-destructive/12 ring-1 ring-destructive/25">
          <Icon className="size-6 text-destructive" aria-hidden />
        </span>
        <h1 className="font-heading text-xl font-semibold text-foreground">
          {title}
        </h1>
        <p className="text-sm text-muted-foreground">{body}</p>
        <Link
          href="/command-center"
          className={cn(
            "mt-2 inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-muted/40 px-4 text-sm font-medium text-foreground transition-colors",
            "hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          )}
        >
          <Sparkles className="size-4 text-primary" />
          Go to Command Center
        </Link>
      </div>
    </InviteCardShell>
  );
}
