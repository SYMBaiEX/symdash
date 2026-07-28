"use client";

/**
 * RolesPanel — a Discord-style role manager for a company ("server").
 *
 * Lists roles (api.roles.listRoles) with a color swatch, name, permission
 * summary, and live member/agent counts (derived from api.roles.listAssignments).
 * Owner/admins can create roles (name + color + permission checklist), edit and
 * delete persisted roles (system roles can't be deleted), and assign roles to
 * BOTH human members (api.invites.listMembers) and AI agents (api.world.agentViews).
 * Administrator and Manage Agents are owner-controlled capabilities: only the
 * owner can grant, revoke, or assign roles that contain either permission.
 *
 * Built-in default roles surface read-only with a "default" badge until they're
 * persisted (their `_id` is null) — only roles with a real `_id` are editable /
 * assignable. ALL mutating controls are gated on roles.myRoleSummary.canManage.
 */

import * as React from "react";
import { useQuery, useMutation } from "convex/react";
import {
  Shield,
  Plus,
  Pencil,
  Trash2,
  Loader2,
  Check,
  X,
  Users,
  Bot,
  Crown,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  ShieldAlert,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import {
  PERMISSIONS,
  PERMISSION_CATEGORIES,
  OWNER_CONTROLLED_PERMISSIONS,
} from "@/convex/lib/permissions";
import { agentHue } from "@/components/chat/types";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

// ---------------------------------------------------------------------------
// Types — mirror the exact return shapes of the roles / members / agents queries.
// ---------------------------------------------------------------------------

interface RoleView {
  _id: Id<"companyRoles"> | null;
  key: string;
  name: string;
  color: string | null;
  permissions: string[];
  isSystem: boolean;
  hoist: boolean;
  mentionable: boolean;
  order: number;
}

interface AssignmentRow {
  _id: Id<"roleAssignments">;
  roleId: Id<"companyRoles">;
  subjectType: "member" | "agent";
  userId: Id<"users"> | null;
  agentId: Id<"agents"> | null;
}

interface MemberRow {
  userId: Id<"users">;
  name: string | null;
  email: string | null;
  role: "owner" | "admin" | "member" | "guest";
  isOwner: boolean;
}

interface AgentRow {
  id: Id<"agents">;
  name: string;
  roleKey: string;
  isCeo: boolean;
}

/** A small, friendly palette for the role color picker. */
const ROLE_COLORS = [
  "oklch(0.72 0.18 246)",   // azure
  "oklch(0.68 0.22 292)",   // violet
  "oklch(0.76 0.17 195)",   // cyan
  "oklch(0.74 0.19 162)",   // mint
  "oklch(0.72 0.19 26)",    // coral
  "oklch(0.70 0.20 325)",   // magenta
  "oklch(0.78 0.18 135)",   // lime
  "oklch(0.74 0.17 178)",   // teal
  "oklch(0.66 0.22 270)",   // indigo
  "oklch(0.56 0.135 246)",  // muted azure
];

const DEFAULT_SWATCH = "oklch(0.56 0.135 246)";

// ---------------------------------------------------------------------------
// RolesPanel
// ---------------------------------------------------------------------------

export function RolesPanel({ companyId }: { companyId: Id<"companies"> }) {
  const roles = useQuery(api.roles.listRoles, { companyId }) as
    | RoleView[]
    | undefined;
  const assignments = useQuery(api.roles.listAssignments, { companyId }) as
    | AssignmentRow[]
    | undefined;
  const summary = useQuery(api.roles.myRoleSummary, { companyId });

  const createRole = useMutation(api.roles.createRole);
  const reorderRoles = useMutation(api.roles.reorderRoles);

  const canManage = summary?.canManage ?? false;
  const isOwner = summary?.isOwner ?? false;

  // Move a role up/down in the hierarchy. Only works once roles are persisted
  // (every row has a real _id); swaps the two and saves the full new order.
  const moveRole = React.useCallback(
    (idx: number, dir: -1 | 1) => {
      const list = roles ?? [];
      const target = idx + dir;
      if (target < 0 || target >= list.length) return;
      if (list.some((r) => !r._id)) return; // unseeded defaults — no reorder
      const next = [...list];
      [next[idx], next[target]] = [next[target], next[idx]];
      void reorderRoles({
        companyId,
        orderedRoleIds: next.map((r) => r._id!),
      }).catch(() => toast.error("Couldn't reorder roles."));
    },
    [roles, reorderRoles, companyId],
  );

  const [creating, setCreating] = React.useState(false);
  const [editingId, setEditingId] = React.useState<string | null>(null);

  // Per-role member/agent counts derived from the assignment list.
  const counts = React.useMemo(() => {
    const m = new Map<string, { members: number; agents: number }>();
    for (const a of assignments ?? []) {
      const k = String(a.roleId);
      const c = m.get(k) ?? { members: 0, agents: 0 };
      if (a.subjectType === "member") c.members += 1;
      else c.agents += 1;
      m.set(k, c);
    }
    return m;
  }, [assignments]);

  const handleCreate = async (
    name: string,
    color: string,
    permissions: string[],
    hoist: boolean,
    mentionable: boolean,
  ) => {
    try {
      await createRole({ companyId, name, color, permissions, hoist, mentionable });
      toast.success(`Role "${name}" created`);
      setCreating(false);
    } catch {
      toast.error("Couldn't create that role.");
    }
  };

  const loading = roles === undefined || summary === undefined;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Header / create action */}
      <div className="flex items-center justify-between gap-3 pb-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-1.5 font-heading text-sm font-semibold text-foreground">
            <Shield className="size-4 text-primary" aria-hidden />
            Roles
          </h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Color-coded roles for members and agents.
          </p>
        </div>
        {canManage && !creating && (
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-primary/12 px-3 text-sm font-medium text-primary transition-colors hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus className="size-4" aria-hidden />
            New role
          </button>
        )}
      </div>

      {!canManage && !loading && (
        <div className="mb-3 flex items-center gap-2 rounded-xl border border-border/60 bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
          <ShieldAlert className="size-3.5 shrink-0 text-[var(--sc-warning)]" aria-hidden />
          You need admin access to manage roles. Viewing read-only.
        </div>
      )}

      {isOwner && !loading && (
        <div className="mb-3 flex items-start gap-2 rounded-xl border border-primary/20 bg-primary/[0.06] px-3 py-2 text-xs text-muted-foreground">
          <Crown className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden />
          <span>
            To delegate AI management, enable <strong>Manage Agents</strong> on
            an Admin or Moderator role, then assign that role to the trusted
            member.
          </span>
        </div>
      )}

      <ScrollArea className="min-h-0 flex-1 -mx-1">
        <div className="space-y-1.5 px-1 pb-2">
          {creating && (
            <RoleEditor
              mode="create"
              initialName=""
              initialColor={ROLE_COLORS[5]}
              initialPermissions={[]}
              canManageOwnerPermissions={isOwner}
              onCancel={() => setCreating(false)}
              onSubmit={handleCreate}
            />
          )}

          {loading ? (
            <RoleSkeletons />
          ) : (roles ?? []).length === 0 ? (
            <p className="rounded-xl border border-dashed border-border/60 px-3 py-6 text-center text-xs text-muted-foreground">
              No roles yet.
            </p>
          ) : (
            (roles ?? []).map((role, idx) => {
              const id = role._id ? String(role._id) : `default:${role.key}`;
              const c = role._id
                ? counts.get(String(role._id)) ?? { members: 0, agents: 0 }
                : { members: 0, agents: 0 };
              return editingId === id && role._id ? (
                <RoleEditor
                  key={id}
                  mode="edit"
                  roleId={role._id}
                  initialName={role.name}
                  initialColor={role.color ?? DEFAULT_SWATCH}
                  initialPermissions={role.permissions}
                  canManageOwnerPermissions={isOwner}
                  initialHoist={role.hoist}
                  initialMentionable={role.mentionable}
                  isSystem={role.isSystem}
                  onCancel={() => setEditingId(null)}
                  onDone={() => setEditingId(null)}
                />
              ) : (
                <RoleCard
                  key={id}
                  companyId={companyId}
                  role={role}
                  memberCount={c.members}
                  agentCount={c.agents}
                  canManage={canManage}
                  isOwner={isOwner}
                  assignments={assignments ?? []}
                  onEdit={() => role._id && setEditingId(id)}
                  onMoveUp={idx > 0 ? () => moveRole(idx, -1) : undefined}
                  onMoveDown={
                    idx < (roles ?? []).length - 1
                      ? () => moveRole(idx, 1)
                      : undefined
                  }
                />
              );
            })
          )}
        </div>
      </ScrollArea>
    </div>
  );
}

// ---------------------------------------------------------------------------
// RoleCard — one role row: swatch + name + permission/count summary, with an
// edit/delete menu and an expandable "Assign" panel (members + agents).
// ---------------------------------------------------------------------------

function RoleCard({
  companyId,
  role,
  memberCount,
  agentCount,
  canManage,
  isOwner,
  assignments,
  onEdit,
  onMoveUp,
  onMoveDown,
}: {
  companyId: Id<"companies">;
  role: RoleView;
  memberCount: number;
  agentCount: number;
  canManage: boolean;
  isOwner: boolean;
  assignments: AssignmentRow[];
  onEdit: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}) {
  const swatch = role.color ?? DEFAULT_SWATCH;
  const persisted = role._id != null;
  const hasOwnerControlledAccess = role.permissions.some((permission) =>
    OWNER_CONTROLLED_PERMISSIONS.has(permission),
  );
  const [assignOpen, setAssignOpen] = React.useState(false);
  const deleteRole = useMutation(api.roles.deleteRole);
  const [deleting, setDeleting] = React.useState(false);

  const confirmDelete = async () => {
    if (!role._id) return;
    if (
      typeof window !== "undefined" &&
      !window.confirm(`Delete the "${role.name}" role? This can't be undone.`)
    ) {
      return;
    }
    setDeleting(true);
    try {
      await deleteRole({ roleId: role._id });
      toast.success(`Role "${role.name}" deleted`);
    } catch (err) {
      const msg = String((err as Error)?.message ?? "");
      toast.error(
        msg.includes("CANNOT_DELETE_SYSTEM_ROLE")
          ? "System roles can't be deleted."
          : "Couldn't delete that role.",
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="rounded-xl border border-border/50 bg-muted/15">
      <div className="flex items-center gap-2.5 px-3 py-2.5">
        <span
          aria-hidden
          className="size-3.5 shrink-0 rounded-full ring-1 ring-inset ring-white/15"
          style={{
            background: swatch,
            boxShadow: `0 0 8px color-mix(in oklch, ${swatch} 60%, transparent)`,
          }}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-sm font-medium text-foreground">
              {role.name}
            </span>
            {role.isSystem && (
              <span className="shrink-0 rounded-md bg-primary/12 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                system
              </span>
            )}
            {!persisted && (
              <span className="shrink-0 rounded-md bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                default
              </span>
            )}
          </div>
          <div className="mt-0.5 flex items-center gap-2 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Users className="size-3" aria-hidden />
              {memberCount}
            </span>
            <span className="inline-flex items-center gap-1">
              <Bot className="size-3" aria-hidden />
              {agentCount}
            </span>
            {role.permissions.length > 0 && (
              <>
                <span aria-hidden>·</span>
                <span className="truncate">
                  {role.permissions.length} permission
                  {role.permissions.length === 1 ? "" : "s"}
                </span>
              </>
            )}
          </div>
        </div>

        {canManage && persisted && (
          <div className="flex shrink-0 items-center gap-0.5">
            <div className="flex flex-col">
              <button
                type="button"
                onClick={onMoveUp}
                disabled={!onMoveUp}
                aria-label="Move role up"
                title="Move up"
                className="flex size-4 items-center justify-center rounded text-muted-foreground/70 transition-colors hover:text-foreground disabled:opacity-30"
              >
                <ChevronUp className="size-3.5" aria-hidden />
              </button>
              <button
                type="button"
                onClick={onMoveDown}
                disabled={!onMoveDown}
                aria-label="Move role down"
                title="Move down"
                className="flex size-4 items-center justify-center rounded text-muted-foreground/70 transition-colors hover:text-foreground disabled:opacity-30"
              >
                <ChevronDown className="size-3.5" aria-hidden />
              </button>
            </div>
            {(!hasOwnerControlledAccess || isOwner) && (
              <button
                type="button"
                onClick={() => setAssignOpen((o) => !o)}
                aria-expanded={assignOpen}
                className={cn(
                  "flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  assignOpen
                    ? "bg-primary/15 text-primary"
                    : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
                )}
              >
                Assign
                <ChevronRight
                  className={cn(
                    "size-3.5 transition-transform",
                    assignOpen && "motion-safe:rotate-90",
                  )}
                  aria-hidden
                />
              </button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={`${role.name} role options`}
                  disabled={deleting}
                  className="flex size-8 items-center justify-center rounded-lg text-muted-foreground/70 transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {deleting ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Pencil className="size-3.5" />
                  )}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-[9rem]">
                <DropdownMenuItem onSelect={onEdit}>
                  <Pencil className="size-4" />
                  Edit role
                </DropdownMenuItem>
                {!role.isSystem && (
                  <DropdownMenuItem
                    variant="destructive"
                    onSelect={() => void confirmDelete()}
                  >
                    <Trash2 className="size-4" />
                    Delete role
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>

      {assignOpen &&
        canManage &&
        role._id &&
        (!hasOwnerControlledAccess || isOwner) && (
          <AssignPanel
            companyId={companyId}
            roleId={role._id}
            assignments={assignments}
          />
        )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// AssignPanel — assign this role to members + agents. Each subject row is a
// toggle calling assignRole / unassignRole.
// ---------------------------------------------------------------------------

function AssignPanel({
  companyId,
  roleId,
  assignments,
}: {
  companyId: Id<"companies">;
  roleId: Id<"companyRoles">;
  assignments: AssignmentRow[];
}) {
  const members = useQuery(api.invites.listMembers, { companyId }) as
    | MemberRow[]
    | undefined;
  const agents = useQuery(api.world.agentViews, { companyId }) as
    | AgentRow[]
    | undefined;
  const assignRole = useMutation(api.roles.assignRole);
  const unassignRole = useMutation(api.roles.unassignRole);
  const [pending, setPending] = React.useState<string | null>(null);

  // Fast lookups for "is this subject already in this role?".
  const memberHas = React.useMemo(() => {
    const s = new Set<string>();
    for (const a of assignments) {
      if (a.roleId === roleId && a.subjectType === "member" && a.userId)
        s.add(String(a.userId));
    }
    return s;
  }, [assignments, roleId]);
  const agentHas = React.useMemo(() => {
    const s = new Set<string>();
    for (const a of assignments) {
      if (a.roleId === roleId && a.subjectType === "agent" && a.agentId)
        s.add(String(a.agentId));
    }
    return s;
  }, [assignments, roleId]);

  const toggleMember = async (userId: Id<"users">, has: boolean) => {
    setPending(`m:${userId}`);
    try {
      if (has) await unassignRole({ companyId, roleId, userId });
      else await assignRole({ companyId, roleId, subjectType: "member", userId });
    } catch {
      toast.error("Couldn't update that assignment.");
    } finally {
      setPending(null);
    }
  };

  const toggleAgent = async (agentId: Id<"agents">, has: boolean) => {
    setPending(`a:${agentId}`);
    try {
      if (has) await unassignRole({ companyId, roleId, agentId });
      else await assignRole({ companyId, roleId, subjectType: "agent", agentId });
    } catch {
      toast.error("Couldn't update that assignment.");
    } finally {
      setPending(null);
    }
  };

  const loading = members === undefined || agents === undefined;

  return (
    <div className="border-t border-border/50 px-3 py-2.5">
      {loading ? (
        <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" />
          Loading members & agents…
        </div>
      ) : (
        <div className="space-y-3">
          {/* Members */}
          <div>
            <p className="mb-1 px-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/70">
              Members
            </p>
            {(members ?? []).length === 0 ? (
              <p className="px-0.5 py-1 text-xs text-muted-foreground/70">
                No members yet.
              </p>
            ) : (
              <ul className="space-y-0.5">
                {(members ?? []).map((m) => {
                  const has = memberHas.has(String(m.userId));
                  const busy = pending === `m:${m.userId}`;
                  const label = m.name ?? m.email ?? "Member";
                  return (
                    <SubjectToggle
                      key={String(m.userId)}
                      label={label}
                      hue={agentHue(String(m.userId))}
                      isCeo={m.isOwner}
                      assigned={has}
                      busy={busy}
                      onToggle={() => void toggleMember(m.userId, has)}
                    />
                  );
                })}
              </ul>
            )}
          </div>

          {/* Agents */}
          <div>
            <p className="mb-1 px-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/70">
              Agents
            </p>
            {(agents ?? []).length === 0 ? (
              <p className="px-0.5 py-1 text-xs text-muted-foreground/70">
                No agents yet.
              </p>
            ) : (
              <ul className="space-y-0.5">
                {(agents ?? []).map((a) => {
                  const has = agentHas.has(String(a.id));
                  const busy = pending === `a:${a.id}`;
                  return (
                    <SubjectToggle
                      key={String(a.id)}
                      label={a.name}
                      sublabel={a.roleKey}
                      hue={agentHue(String(a.id))}
                      isCeo={a.isCeo}
                      assigned={has}
                      busy={busy}
                      onToggle={() => void toggleAgent(a.id, has)}
                    />
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function SubjectToggle({
  label,
  sublabel,
  hue,
  isCeo,
  assigned,
  busy,
  onToggle,
}: {
  label: string;
  sublabel?: string;
  hue: string;
  isCeo?: boolean;
  assigned: boolean;
  busy: boolean;
  onToggle: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        role="checkbox"
        aria-checked={assigned}
        onClick={onToggle}
        disabled={busy}
        className={cn(
          "group flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          assigned ? "bg-primary/10" : "hover:bg-muted/40",
        )}
      >
        <span
          aria-hidden
          className="flex size-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold"
          style={{
            background: `color-mix(in oklch, ${hue} 22%, transparent)`,
            color: hue,
            border: `1px solid color-mix(in oklch, ${hue} 45%, transparent)`,
          }}
        >
          {label.charAt(0).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1">
            <span className="truncate text-sm text-foreground">{label}</span>
            {isCeo && (
              <Crown className="size-3 shrink-0 text-primary" aria-label="owner" />
            )}
          </span>
          {sublabel && (
            <span className="block truncate text-[11px] text-muted-foreground">
              {sublabel}
            </span>
          )}
        </span>
        <span
          aria-hidden
          className={cn(
            "flex size-5 shrink-0 items-center justify-center rounded-md border transition-colors",
            assigned
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border/70 text-transparent group-hover:border-border",
          )}
        >
          {busy ? (
            <Loader2 className="size-3.5 animate-spin text-foreground" />
          ) : (
            <Check className="size-3.5" />
          )}
        </span>
      </button>
    </li>
  );
}

// ---------------------------------------------------------------------------
// RoleEditor — the create / edit form (name + color picker + permissions).
// ---------------------------------------------------------------------------

function RoleEditor({
  mode,
  roleId,
  initialName,
  initialColor,
  initialPermissions,
  canManageOwnerPermissions,
  initialHoist = false,
  initialMentionable = false,
  isSystem,
  onCancel,
  onSubmit,
  onDone,
}: {
  mode: "create" | "edit";
  roleId?: Id<"companyRoles">;
  initialName: string;
  initialColor: string;
  initialPermissions: string[];
  canManageOwnerPermissions: boolean;
  initialHoist?: boolean;
  initialMentionable?: boolean;
  isSystem?: boolean;
  onCancel: () => void;
  onSubmit?: (
    name: string,
    color: string,
    permissions: string[],
    hoist: boolean,
    mentionable: boolean,
  ) => void;
  onDone?: () => void;
}) {
  const updateRole = useMutation(api.roles.updateRole);
  const [name, setName] = React.useState(initialName);
  const [color, setColor] = React.useState(initialColor);
  const [perms, setPerms] = React.useState<Set<string>>(
    new Set(initialPermissions),
  );
  const [hoist, setHoist] = React.useState(initialHoist);
  const [mentionable, setMentionable] = React.useState(initialMentionable);
  const [saving, setSaving] = React.useState(false);

  const togglePerm = (key: string) => {
    setPerms((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed || saving) return;
    const permissions = [...perms];
    if (mode === "create") {
      setSaving(true);
      await Promise.resolve(
        onSubmit?.(trimmed, color, permissions, hoist, mentionable),
      );
      setSaving(false);
      return;
    }
    if (!roleId) return;
    setSaving(true);
    try {
      await updateRole({ roleId, name: trimmed, color, permissions, hoist, mentionable });
      toast.success("Role updated");
      onDone?.();
    } catch {
      toast.error("Couldn't save that role.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-xl border border-primary/30 bg-muted/20 p-3">
      <div className="flex items-center gap-2">
        <span
          aria-hidden
          className="size-3.5 shrink-0 rounded-full ring-1 ring-inset ring-white/15"
          style={{
            background: color,
            boxShadow: `0 0 8px color-mix(in oklch, ${color} 60%, transparent)`,
          }}
        />
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void submit();
            if (e.key === "Escape") onCancel();
          }}
          placeholder="Role name"
          aria-label="Role name"
          className="glass-inset h-9 min-w-0 flex-1 rounded-lg bg-transparent px-2.5 text-sm text-foreground outline-none placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-ring"
        />
      </div>

      {/* Color picker */}
      <div className="mt-2.5">
        <p className="mb-1.5 px-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/70">
          Color
        </p>
        <div className="flex flex-wrap gap-1.5">
          {ROLE_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Use color ${c}`}
              aria-pressed={color === c}
              onClick={() => setColor(c)}
              className={cn(
                "size-7 rounded-full ring-1 ring-inset ring-white/15 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                color === c && "ring-2 ring-offset-2 ring-offset-background",
              )}
              style={{ background: c }}
            >
              {color === c && (
                <Check className="mx-auto size-3.5 text-black/70" aria-hidden />
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Permissions */}
      <div className="mt-3">
        <p className="mb-1.5 px-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/70">
          Permissions
        </p>
        <div className="space-y-3">
          {PERMISSION_CATEGORIES.map((cat) => {
            const permsInCat = PERMISSIONS.filter(
              (p) => p.category === cat.category,
            );
            if (permsInCat.length === 0) return null;
            return (
              <div key={cat.category}>
                <p className="mb-1 px-0.5 text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground/55">
                  {cat.label}
                </p>
                <ul className="space-y-1">
                  {permsInCat.map((p) => {
                    const on = perms.has(p.key);
                    const ownerOnly =
                      OWNER_CONTROLLED_PERMISSIONS.has(p.key);
                    const disabled =
                      ownerOnly && !canManageOwnerPermissions;
                    return (
                      <li key={p.key}>
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={on}
                          aria-disabled={disabled}
                          disabled={disabled}
                          onClick={() => togglePerm(p.key)}
                          className={cn(
                            "group flex w-full items-start gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors",
                            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            on ? "bg-primary/10" : "hover:bg-muted/40",
                            disabled &&
                              "cursor-not-allowed opacity-55 hover:bg-transparent",
                          )}
                        >
                          <span
                            aria-hidden
                            className={cn(
                              "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border transition-colors",
                              on
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border/70 text-transparent group-hover:border-border",
                            )}
                          >
                            <Check className="size-3" />
                          </span>
                          <span className="min-w-0">
                            <span className="block text-sm text-foreground">
                              {p.label}
                            </span>
                            <span className="block text-[11px] text-muted-foreground">
                              {p.hint}
                              {ownerOnly && (
                                <span className="ml-1 text-amber-400">
                                  Owner controlled.
                                </span>
                              )}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
        {isSystem && (
          <p className="mt-1.5 px-0.5 text-[11px] text-muted-foreground/70">
            This is a system role — it can be recolored & renamed but not deleted.
          </p>
        )}
      </div>

      {/* Display options */}
      <div className="mt-3 space-y-1.5">
        <label className="flex cursor-pointer items-center gap-2.5 rounded-lg px-1 py-1">
          <input
            type="checkbox"
            checked={hoist}
            onChange={(e) => setHoist(e.target.checked)}
            className="size-4 accent-primary"
          />
          <span className="text-sm text-foreground">
            Display separately
            <span className="ml-1 text-[11px] text-muted-foreground">
              (own section in the member list)
            </span>
          </span>
        </label>
        <label className="flex cursor-pointer items-center gap-2.5 rounded-lg px-1 py-1">
          <input
            type="checkbox"
            checked={mentionable}
            onChange={(e) => setMentionable(e.target.checked)}
            className="size-4 accent-primary"
          />
          <span className="text-sm text-foreground">
            Allow @mention
            <span className="ml-1 text-[11px] text-muted-foreground">
              (anyone can ping this role)
            </span>
          </span>
        </label>
      </div>

      {/* Actions */}
      <div className="mt-3 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="flex h-9 items-center gap-1.5 rounded-xl px-3 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-4" aria-hidden />
          Cancel
        </button>
        <button
          type="button"
          onClick={() => void submit()}
          disabled={!name.trim() || saving}
          className={cn(
            "flex h-9 min-w-[96px] items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-medium transition-all",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
            !name.trim() || saving
              ? "cursor-not-allowed bg-muted/50 text-muted-foreground"
              : "bg-primary text-primary-foreground hover:brightness-110",
          )}
        >
          {saving ? (
            <>
              <Loader2 className="size-4 animate-spin" />
              Saving…
            </>
          ) : mode === "create" ? (
            "Create role"
          ) : (
            "Save"
          )}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// RoleSkeletons — loading placeholders.
// ---------------------------------------------------------------------------

function RoleSkeletons() {
  return (
    <ul className="space-y-1.5" aria-hidden>
      {Array.from({ length: 4 }).map((_, i) => (
        <li
          key={i}
          className="flex items-center gap-2.5 rounded-xl border border-border/50 bg-muted/15 px-3 py-2.5"
        >
          <span className="size-3.5 shrink-0 animate-pulse rounded-full bg-muted/50" />
          <span className="flex-1 space-y-1.5">
            <span
              className="block h-3 animate-pulse rounded bg-muted/50"
              style={{ width: `${40 + ((i * 17) % 30)}%` }}
            />
            <span className="block h-2.5 w-20 animate-pulse rounded bg-muted/40" />
          </span>
        </li>
      ))}
    </ul>
  );
}

export default RolesPanel;
