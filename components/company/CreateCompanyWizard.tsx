"use client";

import { useCallback, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "sonner";
import * as Lucide from "lucide-react";
import { cn } from "@/lib/utils";

import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface WizardProps {
  /**
   * Reserved: the lean `createServer` mutation resolves the target workspace
   * server-side, but callers still pass this so the host stays workspace-aware.
   */
  workspaceId: Id<"workspaces">;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onCreated: (id: Id<"companies">) => void;
}

const NAME_MAX = 80;
const DESCRIPTION_MAX = 140;

// ---------------------------------------------------------------------------
// Create a server — low-friction single-step form.
//
// Just a server name (required) + an optional one-line description. On submit
// we call the lean `api.companies.createServer` mutation and route to the new
// server. (Component name kept as CreateCompanyWizard to avoid import churn;
// `companyId` / `api.companies.*` identifiers are intentionally unchanged.)
// ---------------------------------------------------------------------------

/** Pull an invite code out of a pasted link or a raw code. */
function parseInviteCode(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  // `…/invite/<code>` anywhere in the string (full URL or path).
  const m = s.match(/invite\/([A-Za-z0-9_-]+)/i);
  if (m) return m[1];
  // A bare code (no slashes / spaces).
  if (/^[A-Za-z0-9_-]+$/.test(s)) return s;
  // Any other URL — take the last path segment.
  try {
    const seg = new URL(s).pathname.split("/").filter(Boolean).pop();
    return seg ?? null;
  } catch {
    return null;
  }
}

export function CreateCompanyWizard({
  // workspaceId is part of the props contract but the lean mutation resolves
  // the workspace server-side, so it is intentionally not read here.
  open,
  onOpenChange,
  onCreated,
}: WizardProps) {
  const [mode, setMode] = useState<"create" | "join" | "discover">("create");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [creating, setCreating] = useState(false);
  const [invite, setInvite] = useState("");
  const [joining, setJoining] = useState(false);

  const createServer = useMutation(api.companies.createServer);
  const acceptInvite = useMutation(api.invites.acceptInvite);

  const busy = creating || joining;
  const trimmedName = name.trim();
  const canSubmit = trimmedName.length > 0 && !creating;
  const canJoin = parseInviteCode(invite) !== null && !joining;

  const reset = useCallback(() => {
    setName("");
    setDescription("");
    setInvite("");
    setMode("create");
  }, []);

  const handleOpenChange = useCallback(
    (next: boolean) => {
      // Don't let an in-flight create/join be dismissed.
      if (busy) return;
      if (!next) reset();
      onOpenChange(next);
    },
    [busy, reset, onOpenChange],
  );

  const handleJoin = useCallback(async () => {
    const code = parseInviteCode(invite);
    if (!code) {
      toast.error("Enter an invite link or code.");
      return;
    }
    setJoining(true);
    try {
      const res = await acceptInvite({ code });
      toast.success("Joined the server!", { icon: "🎉" });
      onCreated(res.companyId);
      onOpenChange(false);
      reset();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      const friendly = /NOT_FOUND/.test(msg)
        ? "That invite link is invalid."
        : /EXPIRED/.test(msg)
          ? "That invite has expired."
          : /REVOKED/.test(msg)
            ? "That invite was revoked."
            : /FULL/.test(msg)
              ? "That invite has no uses left."
              : "Couldn't join that server.";
      toast.error(friendly);
    } finally {
      setJoining(false);
    }
  }, [invite, acceptInvite, onCreated, onOpenChange, reset]);

  const handleSubmit = useCallback(async () => {
    const serverName = name.trim();
    if (!serverName) return;
    setCreating(true);
    try {
      const result = await createServer({
        // workspaceId is unused by the lean mutation contract, but kept around
        // so the host doesn't need to know which workspace the server lands in.
        name: serverName,
        description: description.trim() || undefined,
      });
      toast.success(`${serverName} is ready!`, {
        description: "Jumping you into your new server.",
        icon: "🚀",
      });
      onCreated(result.companyId);
      onOpenChange(false);
      reset();
    } catch (err) {
      toast.error("Couldn't create server", {
        description: err instanceof Error ? err.message : "Something went wrong",
      });
    } finally {
      setCreating(false);
    }
  }, [name, description, createServer, onCreated, onOpenChange, reset]);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="max-w-md p-0 gap-0 overflow-hidden"
        showCloseButton={false}
      >
        {/* Header */}
        <div className="flex items-start gap-3 border-b border-border bg-muted/20 px-5 py-4">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary ring-1 ring-primary/25">
            {mode === "create" ? (
              <Lucide.Rocket aria-hidden className="size-4" />
            ) : mode === "discover" ? (
              <Lucide.Compass aria-hidden className="size-4" />
            ) : (
              <Lucide.LogIn aria-hidden className="size-4" />
            )}
          </span>
          <div className="min-w-0 flex flex-col gap-0.5">
            <DialogTitle className="text-sm font-semibold tracking-tight">
              {mode === "create"
                ? "Create a server"
                : mode === "discover"
                  ? "Discover servers"
                  : "Join a server"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {mode === "create"
                ? "Give your server a name. You can flesh out the rest later."
                : mode === "discover"
                  ? "Browse public servers and join the ones that look interesting."
                  : "Paste an invite link or code to join an existing server."}
            </DialogDescription>
          </div>
        </div>

        {/* Mode toggle — Create vs Join (Discord-style "+" menu) */}
        <div
          role="tablist"
          aria-label="Add a server"
          className="flex gap-1 border-b border-border bg-muted/10 px-3 py-2"
        >
          {(["create", "join", "discover"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              disabled={busy}
              onClick={() => setMode(m)}
              className={cn(
                "flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                mode === m
                  ? "bg-primary/15 text-primary ring-1 ring-primary/25"
                  : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
              )}
            >
              {m === "create" ? (
                <>
                  <Lucide.Plus aria-hidden className="size-3.5" />
                  Create
                </>
              ) : m === "discover" ? (
                <>
                  <Lucide.Compass aria-hidden className="size-3.5" />
                  Discover
                </>
              ) : (
                <>
                  <Lucide.LogIn aria-hidden className="size-3.5" />
                  Join
                </>
              )}
            </button>
          ))}
        </div>

        {mode === "join" ? (
          /* Join body */
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleJoin();
            }}
            className="flex flex-col gap-4 px-5 py-4"
          >
            <div className="flex flex-col gap-1.5">
              <Label
                htmlFor="invite-code"
                className="text-xs uppercase tracking-wide text-muted-foreground"
              >
                Invite link or code
              </Label>
              <Input
                id="invite-code"
                autoFocus
                placeholder="https://…/invite/abc123  or  abc123"
                value={invite}
                onChange={(e) => setInvite(e.target.value)}
                disabled={joining}
                className="bg-background"
              />
              <p className="text-[11px] text-muted-foreground/70">
                Ask a server admin for an invite link, then paste it here.
              </p>
            </div>
            <DialogFooter className="flex-row items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => handleOpenChange(false)}
                disabled={joining}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={!canJoin}
                className="gap-1.5 ring-glow"
              >
                {joining ? (
                  <>
                    <Lucide.Loader2 aria-hidden className="size-3.5 motion-safe:animate-spin" />
                    Joining…
                  </>
                ) : (
                  <>
                    <Lucide.LogIn aria-hidden className="size-3.5" />
                    Join server
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        ) : mode === "discover" ? (
          <DiscoverPanel
            onJoined={onCreated}
            onClose={() => handleOpenChange(false)}
          />
        ) : (
          /* Create body */
          <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSubmit();
          }}
          className="flex flex-col gap-4 px-5 py-4"
        >
          {/* Server name (required) */}
          <div className="flex flex-col gap-1.5">
            <Label
              htmlFor="server-name"
              className="text-xs uppercase tracking-wide text-muted-foreground"
            >
              Server name
            </Label>
            <Input
              id="server-name"
              autoFocus
              required
              maxLength={NAME_MAX}
              placeholder="e.g. Midnight Lab"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={creating}
              aria-describedby="server-name-hint"
              className="bg-background"
            />
            <p
              id="server-name-hint"
              className="text-[11px] text-muted-foreground/70"
            >
              This is how your server shows up across Space Case.
            </p>
          </div>

          {/* Description (optional) */}
          <div className="flex flex-col gap-1.5">
            <Label
              htmlFor="server-description"
              className="text-xs uppercase tracking-wide text-muted-foreground"
            >
              Description{" "}
              <span className="font-normal lowercase tracking-normal text-muted-foreground/60">
                · optional
              </span>
            </Label>
            <Textarea
              id="server-description"
              maxLength={DESCRIPTION_MAX}
              placeholder="One line on what this server is for."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={creating}
              className="min-h-[60px] resize-none bg-background text-sm"
            />
          </div>

          {/* Footer */}
          <DialogFooter className="flex-row items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => handleOpenChange(false)}
              disabled={creating}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={!canSubmit}
              className="gap-1.5 ring-glow"
            >
              {creating ? (
                <>
                  <Lucide.Loader2 aria-hidden className="size-3.5 motion-safe:animate-spin" />
                  Creating…
                </>
              ) : (
                <>
                  <Lucide.Plus aria-hidden className="size-3.5" />
                  Create server
                </>
              )}
            </Button>
          </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// DiscoverPanel — browse public servers and join without an invite.
// ---------------------------------------------------------------------------

function DiscoverPanel({
  onJoined,
  onClose,
}: {
  onJoined: (id: Id<"companies">) => void;
  onClose: () => void;
}) {
  const servers = useQuery(api.companies.listPublic, {});
  const joinPublic = useMutation(api.companies.joinPublicServer);
  const [joiningId, setJoiningId] = useState<string | null>(null);

  const handleJoin = useCallback(
    async (id: Id<"companies">) => {
      setJoiningId(String(id));
      try {
        const res = await joinPublic({ companyId: id });
        toast.success("Joined the server!", { icon: "🎉" });
        onJoined(res.companyId);
        onClose();
      } catch {
        toast.error("Couldn't join that server.");
      } finally {
        setJoiningId(null);
      }
    },
    [joinPublic, onJoined, onClose],
  );

  const loading = servers === undefined;

  return (
    <div className="px-3 py-3">
      <div className="max-h-[340px] space-y-2 overflow-y-auto pr-1">
        {loading ? (
          [0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-[60px] animate-pulse rounded-xl border border-border bg-muted/20"
            />
          ))
        ) : servers.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
            <Lucide.Compass
              aria-hidden
              className="size-6 text-muted-foreground/50"
            />
            <p className="text-sm text-muted-foreground">No public servers yet.</p>
            <p className="max-w-[16rem] text-xs text-muted-foreground/70">
              A server owner can turn on “Discoverable” in Server Settings to list
              it here.
            </p>
          </div>
        ) : (
          servers.map((s) => {
            const busy = joiningId === String(s._id);
            return (
              <div
                key={s._id}
                className="flex items-center gap-3 rounded-xl border border-border bg-muted/10 px-3 py-2.5"
              >
                <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-primary/12 text-sm font-semibold text-primary ring-1 ring-primary/20">
                  {s.iconUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={s.iconUrl} alt="" className="size-full object-cover" />
                  ) : (
                    s.name.charAt(0).toUpperCase()
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground">
                    {s.name}
                  </p>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {s.memberCount} member{s.memberCount === 1 ? "" : "s"}
                    {s.description ? ` · ${s.description}` : ""}
                  </p>
                </div>
                {s.isMember ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="gap-1.5"
                    onClick={() => {
                      onJoined(s._id);
                      onClose();
                    }}
                  >
                    <Lucide.ArrowRight aria-hidden className="size-3.5" />
                    Open
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    className="gap-1.5 ring-glow"
                    disabled={busy}
                    onClick={() => void handleJoin(s._id)}
                  >
                    {busy ? (
                      <Lucide.Loader2
                        aria-hidden
                        className="size-3.5 motion-safe:animate-spin"
                      />
                    ) : (
                      <Lucide.Plus aria-hidden className="size-3.5" />
                    )}
                    Join
                  </Button>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
