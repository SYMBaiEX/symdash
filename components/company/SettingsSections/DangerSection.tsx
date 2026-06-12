"use client";

/**
 * DangerSection — destructive server actions:
 *  • Archive server    (api.companies.archive)
 *  • Unarchive server  (api.companies.setStatus → "active"), shown when archived
 *  • Transfer ownership (api.companies.transferOwnership) — owner-only
 *
 * The component reads the company's current status directly so it can toggle
 * between Archive / Unarchive without requiring the parent to pass it. Each
 * action requires `canManage` and uses a typed-confirmation dialog before
 * executing. Non-admins see a read-only note. Transfer ownership is only shown
 * to the current owner.
 */

import * as React from "react";
import { useMutation, useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import { Archive, ArchiveX, AlertTriangle, Loader2, ArrowRightLeft, Check } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { NoAccessNote } from "./NoAccessNote";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

// ---------------------------------------------------------------------------
// Confirmation dialog (shared by Archive + Unarchive)
// ---------------------------------------------------------------------------

function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  confirmPhrase,
  destructive,
  busy,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  /** Phrase the user must type to unlock the button. */
  confirmPhrase: string;
  destructive?: boolean;
  busy: boolean;
  onConfirm: () => void;
}) {
  const [typed, setTyped] = React.useState("");
  const inputId = React.useId();
  const confirmable = typed.trim().toLowerCase() === confirmPhrase.trim().toLowerCase();

  // Reset typed value when the dialog opens.
  // Render-time adjustment (https://react.dev/reference/react/useState#storing-information-from-previous-renders).
  const [prevOpen, setPrevOpen] = React.useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) setTyped("");
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-panel max-w-md rounded-2xl border border-white/[0.08]">
        <DialogHeader>
          <DialogTitle className="font-heading text-base">{title}</DialogTitle>
          <DialogDescription className="text-sm leading-relaxed text-muted-foreground">
            {description}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-1.5 py-2">
          <label
            htmlFor={inputId}
            className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80"
          >
            <AlertTriangle
              className={cn(
                "size-3.5",
                destructive ? "text-destructive" : "text-[var(--color-status-warning)]",
              )}
              aria-hidden
            />
            Type{" "}
            <span className="font-mono normal-case tracking-normal text-foreground">
              {confirmPhrase}
            </span>{" "}
            to confirm
          </label>
          <input
            id={inputId}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && confirmable && !busy) onConfirm();
            }}
            placeholder={confirmPhrase}
            aria-label={`Type ${confirmPhrase} to confirm`}
            className="glass-inset h-10 w-full rounded-xl bg-transparent px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground/50 focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={busy}
            className="rounded-xl"
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!confirmable || busy}
            onClick={onConfirm}
            className={cn(
              "rounded-xl",
              destructive
                ? "bg-destructive text-destructive-foreground hover:brightness-110"
                : "bg-primary text-primary-foreground",
            )}
          >
            {busy ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden />
            ) : null}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Danger card item
// ---------------------------------------------------------------------------

function DangerCard({
  icon: Icon,
  title,
  description,
  actionLabel,
  destructive,
  onAction,
}: {
  icon: React.ElementType;
  title: string;
  description: React.ReactNode;
  actionLabel: string;
  destructive?: boolean;
  onAction: () => void;
}) {
  return (
    <div
      className={cn(
        "rounded-2xl border p-4",
        destructive
          ? "border-destructive/30 bg-destructive/[0.06]"
          : "border-[var(--color-status-warning)]/25 bg-[var(--color-status-warning)]/[0.04]",
      )}
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-xl",
            destructive
              ? "bg-destructive/15 text-destructive"
              : "bg-[var(--color-status-warning)]/12 text-[var(--color-status-warning)]",
          )}
        >
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {description}
          </p>
          <button
            type="button"
            onClick={onAction}
            className={cn(
              "mt-3 inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-sm font-medium transition-all",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
              destructive
                ? "border border-destructive/40 bg-destructive/10 text-destructive hover:bg-destructive/20"
                : "border border-[var(--color-status-warning)]/35 bg-[var(--color-status-warning)]/8 text-[var(--color-status-warning)] hover:bg-[var(--color-status-warning)]/15",
            )}
          >
            <Icon className="size-3.5" aria-hidden />
            {actionLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Transfer ownership dialog — member picker + confirm
// ---------------------------------------------------------------------------

interface MemberRow {
  userId: Id<"users">;
  name: string | null;
  email: string | null;
  isViewer: boolean;
  isOwner: boolean;
}

function TransferOwnershipDialog({
  open,
  onOpenChange,
  companyId,
  serverName,
  busy,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  companyId: Id<"companies">;
  serverName: string;
  busy: boolean;
  onConfirm: (newOwnerUserId: Id<"users">) => void;
}) {
  const members = useQuery(api.invites.listMembers, { companyId }) as
    | MemberRow[]
    | undefined;

  const [selectedUserId, setSelectedUserId] = React.useState<Id<"users"> | null>(null);
  const [confirmed, setConfirmed] = React.useState(false);

  // Reset state when the dialog opens.
  // Render-time adjustment (https://react.dev/reference/react/useState#storing-information-from-previous-renders).
  const [prevOpen, setPrevOpen] = React.useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setSelectedUserId(null);
      setConfirmed(false);
    }
  }

  // Non-owner, non-viewer candidates only.
  const candidates = (members ?? []).filter((m) => !m.isViewer && !m.isOwner);
  const selected = candidates.find((m) => String(m.userId) === String(selectedUserId));
  const selectedLabel = selected ? (selected.name ?? selected.email ?? "Member") : null;

  const canConfirm = Boolean(selectedUserId) && confirmed && !busy;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-panel max-w-md rounded-2xl border border-white/[0.08]">
        <DialogHeader>
          <DialogTitle className="font-heading text-base">Transfer server ownership</DialogTitle>
          <DialogDescription className="text-sm leading-relaxed text-muted-foreground">
            You are permanently transferring ownership of{" "}
            <span className="font-medium text-foreground">{serverName}</span> to
            another member. You will become an admin. This cannot be undone
            without the new owner&apos;s cooperation.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          {/* Member picker */}
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">
              New owner
            </p>
            {members === undefined ? (
              <div className="flex items-center gap-2 rounded-xl border border-border/50 px-3 py-2.5 text-sm text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" aria-hidden />
                Loading members…
              </div>
            ) : candidates.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border/60 px-3 py-4 text-center text-xs text-muted-foreground">
                No other members to transfer to. Invite someone first.
              </div>
            ) : (
              <ul className="max-h-48 space-y-1 overflow-y-auto rounded-xl border border-border/50 p-1">
                {candidates.map((m) => {
                  const label = m.name ?? m.email ?? "Member";
                  const isSelected = String(m.userId) === String(selectedUserId);
                  return (
                    <li key={String(m.userId)}>
                      <button
                        type="button"
                        onClick={() => setSelectedUserId(m.userId)}
                        className={cn(
                          "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors",
                          isSelected
                            ? "bg-primary/15 text-foreground"
                            : "hover:bg-muted/30 text-foreground",
                        )}
                      >
                        <span
                          aria-hidden
                          className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted/30 text-xs font-semibold"
                        >
                          {label.charAt(0).toUpperCase()}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{label}</span>
                        {isSelected && (
                          <Check
                            className="size-3.5 shrink-0 text-primary"
                            aria-hidden
                          />
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Explicit checkbox confirmation */}
          {selectedLabel && (
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[var(--color-status-warning)]/30 bg-[var(--color-status-warning)]/[0.05] p-3">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="mt-0.5 size-4 shrink-0 cursor-pointer accent-primary"
              />
              <span className="text-xs leading-relaxed text-muted-foreground">
                I understand that{" "}
                <span className="font-semibold text-foreground">{selectedLabel}</span>{" "}
                will become the owner of{" "}
                <span className="font-semibold text-foreground">{serverName}</span>{" "}
                and I will become an admin. This action is irreversible without
                their cooperation.
              </span>
            </label>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={busy}
            className="rounded-xl"
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!canConfirm}
            onClick={() => {
              if (selectedUserId) onConfirm(selectedUserId);
            }}
            className="rounded-xl border border-[var(--color-status-warning)]/40 bg-[var(--color-status-warning)]/10 text-[var(--color-status-warning)] hover:bg-[var(--color-status-warning)]/20"
          >
            {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : null}
            Transfer ownership
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export function DangerSection({
  companyId,
  canManage,
  serverName,
}: {
  companyId: Id<"companies">;
  canManage: boolean;
  serverName: string | null;
}) {
  const archive = useMutation(api.companies.archive);
  const unarchive = useMutation(api.companies.setStatus);
  const transferOwnership = useMutation(api.companies.transferOwnership);
  const router = useRouter();

  // Read the current company status so we can toggle Archive ↔ Unarchive.
  const company = useQuery(api.companies.get, { companyId });
  const isArchived = company?.status === "archived";

  // Viewer's effective company tier — used to gate Transfer Ownership to the
  // owner only. getViewerTier uses tryCompanyRoleTier which checks createdBy,
  // workspace owner, and companyMembers.role, so it works even when the owner
  // has no explicit companyMembers row (pure workspace-owner path).
  const viewerTier = useQuery(api.companies.getViewerTier, { companyId });
  const isOwner = viewerTier === "owner";

  const [archiveOpen, setArchiveOpen] = React.useState(false);
  const [unarchiveOpen, setUnarchiveOpen] = React.useState(false);
  const [transferOpen, setTransferOpen] = React.useState(false);
  const [archiveBusy, setArchiveBusy] = React.useState(false);
  const [unarchiveBusy, setUnarchiveBusy] = React.useState(false);
  const [transferBusy, setTransferBusy] = React.useState(false);

  const label = serverName?.trim() || "this server";

  const onArchive = async () => {
    if (archiveBusy) return;
    setArchiveBusy(true);
    try {
      await archive({ companyId });
      toast.success(`${label} archived`);
      setArchiveOpen(false);
      router.push("/command-center");
    } catch {
      toast.error("Couldn't archive this server.");
      setArchiveBusy(false);
    }
  };

  const onUnarchive = async () => {
    if (unarchiveBusy) return;
    setUnarchiveBusy(true);
    try {
      await unarchive({ companyId, status: "active" });
      toast.success(`${label} is back in service.`);
      setUnarchiveOpen(false);
    } catch {
      toast.error("Couldn't unarchive this server.");
    } finally {
      setUnarchiveBusy(false);
    }
  };

  const onTransferOwnership = async (newOwnerUserId: Id<"users">) => {
    if (transferBusy) return;
    setTransferBusy(true);
    try {
      await transferOwnership({ companyId, newOwnerUserId });
      toast.success("Ownership transferred successfully.");
      setTransferOpen(false);
    } catch (err) {
      const msg = String((err as Error)?.message ?? "");
      if (msg.includes("TRANSFER_NOT_MEMBER")) {
        toast.error("That user is not a member of this server.");
      } else if (msg.includes("TRANSFER_ARCHIVED")) {
        toast.error("Cannot transfer ownership of an archived server.");
      } else if (msg.includes("TRANSFER_SELF")) {
        toast.error("You can't transfer ownership to yourself.");
      } else {
        toast.error("Couldn't transfer ownership. Please try again.");
      }
    } finally {
      setTransferBusy(false);
    }
  };

  if (!canManage) {
    return (
      <NoAccessNote>
        You need admin access to perform destructive server actions.
      </NoAccessNote>
    );
  }

  return (
    <div className="space-y-4">
      {/* Transfer Ownership — only shown to the current owner */}
      {isOwner && !isArchived && (
        <DangerCard
          icon={ArrowRightLeft}
          title="Transfer ownership"
          description={
            <>
              Permanently hand ownership of{" "}
              <span className="font-medium text-foreground">{label}</span> to
              another member. You will become an admin. The new owner can
              reverse this.
            </>
          }
          actionLabel="Transfer ownership"
          destructive={false}
          onAction={() => setTransferOpen(true)}
        />
      )}

      {/* Unarchive — only shown when the server is currently archived */}
      {isArchived && (
        <DangerCard
          icon={ArchiveX}
          title="Unarchive server"
          description={
            <>
              Restore{" "}
              <span className="font-medium text-foreground">{label}</span> — channels,
              members, and agents will reappear in the server rail for everyone.
            </>
          }
          actionLabel="Unarchive server"
          destructive={false}
          onAction={() => setUnarchiveOpen(true)}
        />
      )}

      {/* Archive */}
      {!isArchived && (
        <DangerCard
          icon={Archive}
          title="Archive server"
          description={
            <>
              Hides{" "}
              <span className="font-medium text-foreground">{label}</span> from
              everyone — channels, members, and agents stop appearing in the
              server rail. Reversible by an admin, but the crew goes dark
              immediately.
            </>
          }
          actionLabel="Archive server"
          destructive
          onAction={() => setArchiveOpen(true)}
        />
      )}

      {/* ── Confirmation dialogs ─────────────────────────────────────────── */}

      <ConfirmDialog
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        title={`Archive ${label}?`}
        description={`This hides ${label} from everyone immediately. You can unarchive later from the Danger Zone.`}
        confirmLabel="Archive server"
        confirmPhrase={label}
        destructive
        busy={archiveBusy}
        onConfirm={onArchive}
      />

      <ConfirmDialog
        open={unarchiveOpen}
        onOpenChange={setUnarchiveOpen}
        title={`Unarchive ${label}?`}
        description={`${label} will become visible to all members again and resume appearing in the server rail.`}
        confirmLabel="Unarchive server"
        confirmPhrase={label}
        destructive={false}
        busy={unarchiveBusy}
        onConfirm={onUnarchive}
      />

      <TransferOwnershipDialog
        open={transferOpen}
        onOpenChange={setTransferOpen}
        companyId={companyId}
        serverName={label}
        busy={transferBusy}
        onConfirm={onTransferOwnership}
      />
    </div>
  );
}

export default DangerSection;
