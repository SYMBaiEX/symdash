"use client";

import { createElement } from "react";
import type * as React from "react";
import Link from "next/link";
import * as Lucide from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { SortableContext, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

import { cn } from "@/lib/utils";
import { archetypeByKey } from "@/lib/catalog";
import { RailTooltip } from "@/components/shell/PrimaryNav";
import type { Id } from "@/convex/_generated/dataModel";

/** Stable sortable id for a server pill nested inside an expanded folder. */
export function innerId(
  folderId: Id<"serverFolders">,
  companyId: Id<"companies">,
): string {
  return `inner:${folderId}:${companyId}`;
}

const LucideIcons = Lucide as unknown as Record<string, LucideIcon>;

// ---------------------------------------------------------------------------
// Server-rail primitives — the Discord-style server pill + collapsible folder.
//
// Pill anatomy: a 48px squircle that morphs from rounded-[22px] (idle) toward
// rounded-2xl on hover/active, with a left "pill" indicator that grows from a
// dot (idle) → short (hover) → full (active). The folder square shows a 2×2
// mini-grid of its servers; clicking it expands/collapses the group.
// Presentational only (drag wiring lands in Wave 2).
// ---------------------------------------------------------------------------

export type RailCompany = {
  _id: Id<"companies">;
  name: string;
  archetype: string;
  status: string;
  iconUrl?: string | null;
  unread?: boolean;
};

function initialsOf(name: string): string {
  return (
    name
      .split(/\s+/)
      .map((w) => w[0])
      .slice(0, 2)
      .join("")
      .toUpperCase() || "·"
  );
}

function iconFor(archetype: string): LucideIcon {
  const name = archetypeByKey(archetype)?.icon ?? "Building2";
  return LucideIcons[name] ?? Lucide.Building2;
}

/** The vertical left indicator (Discord's growing pill). */
function PillIndicator({
  active,
  hasUnread,
}: {
  active: boolean;
  hasUnread?: boolean;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "absolute -left-2 top-1/2 w-1 -translate-y-1/2 rounded-r-full bg-foreground transition-all duration-200",
        active
          ? "h-10"
          : hasUnread
            ? "h-2.5 group-hover:h-5"
            : "h-0 group-hover:h-5",
      )}
      style={active ? { boxShadow: "0 0 6px 1px var(--glow)" } : undefined}
    />
  );
}

// ---------------------------------------------------------------------------
// ServerRailItem — a single company "server" pill (Link to its route).
// ---------------------------------------------------------------------------

export function ServerRailItem({
  company,
  active,
  unread = false,
  nested = false,
  expanded = false,
}: {
  company: RailCompany;
  active: boolean;
  unread?: boolean;
  /** Slightly smaller when rendered inside an expanded folder. */
  nested?: boolean;
  /** Render as a labelled row (icon + name) for the expanded rail. */
  expanded?: boolean;
}) {
  const initials = initialsOf(company.name);
  const dim = nested ? "size-9" : "size-12";

  const badge = company.iconUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={company.iconUrl}
      alt=""
      className="size-full object-cover"
      aria-hidden
    />
  ) : initials !== "·" ? (
    initials
  ) : (
    createElement(iconFor(company.archetype), {
      className: "size-4",
      "aria-hidden": true,
    })
  );

  // Expanded rail: full-width row with the squircle icon + the server name.
  if (expanded) {
    return (
      <Link
        href={`/company/${company._id}`}
        aria-label={company.name}
        aria-current={active ? "page" : undefined}
        className={cn(
          "group relative flex h-11 w-full items-center gap-2.5 rounded-xl px-1.5 outline-none transition-all duration-200",
          "focus-visible:ring-2 focus-visible:ring-ring",
          active ? "bg-primary/10" : "hover:bg-primary/8",
        )}
      >
        <PillIndicator active={active} hasUnread={unread} />
        <span
          className={cn(
            "flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-xl text-[11px] font-bold ring-1 transition-all duration-200",
            active
              ? "bg-muted/60 text-primary ring-border/40"
              : "bg-muted/45 text-muted-foreground ring-border/40 group-hover:bg-primary/12 group-hover:text-primary group-hover:ring-primary/40",
          )}
        >
          {badge}
        </span>
        <span
          className={cn(
            "flex-1 truncate text-left text-sm font-medium transition-colors",
            active ? "text-primary" : "text-foreground/90 group-hover:text-foreground",
          )}
        >
          {company.name}
        </span>
        {unread && (
          <span
            aria-hidden
            className="size-2 shrink-0 rounded-full bg-primary"
            style={{ boxShadow: "0 0 6px var(--glow)" }}
          />
        )}
      </Link>
    );
  }

  return (
    <RailTooltip label={company.name}>
      <Link
        href={`/company/${company._id}`}
        aria-label={company.name}
        aria-current={active ? "page" : undefined}
        className={cn(
          "group relative flex items-center justify-center outline-none",
          dim,
        )}
      >
        <PillIndicator active={active} hasUnread={unread} />
        <span
          className={cn(
            "flex size-full items-center justify-center overflow-hidden text-[11px] font-bold transition-all duration-200",
            "ring-1 focus-visible:ring-2 focus-visible:ring-ring",
            active
              ? "rounded-2xl bg-muted/60 text-primary ring-border/40"
              : "rounded-[22px] bg-muted/45 text-muted-foreground ring-border/40 group-hover:rounded-2xl group-hover:bg-primary/12 group-hover:text-primary group-hover:ring-primary/40",
          )}
        >
          {badge}
        </span>
      </Link>
    </RailTooltip>
  );
}

// ---------------------------------------------------------------------------
// ServerFolderItem — a collapsible group of server pills.
// ---------------------------------------------------------------------------

export function ServerFolderItem({
  name,
  color,
  collapsed,
  companies,
  activeCompanyId,
  folderId,
  expanded = false,
  onToggle,
}: {
  name: string;
  color?: string | null;
  collapsed: boolean;
  companies: RailCompany[];
  activeCompanyId: Id<"companies"> | null;
  /** Owning folder id — enables drag of inner servers when expanded. */
  folderId?: Id<"serverFolders">;
  /** Render labelled rows (icon + name) for the expanded rail. */
  expanded?: boolean;
  onToggle: () => void;
}) {
  const containsActive = companies.some((c) => c._id === activeCompanyId);
  const childUnread = companies.some((c) => c.unread);
  const accent = color ?? "var(--primary)";

  // Expanded rail: a labelled folder row with a disclosure chevron, then the
  // member servers (each as its own labelled row) indented beneath when open.
  if (expanded) {
    return (
      <div className="flex w-full flex-col gap-0.5">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          aria-label={`${name} folder`}
          className="group relative flex h-11 w-full items-center gap-2.5 rounded-xl px-1.5 outline-none transition-colors hover:bg-primary/8 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <PillIndicator
            active={containsActive && collapsed}
            hasUnread={collapsed && childUnread}
          />
          <span
            className="flex size-9 shrink-0 items-center justify-center rounded-xl ring-1 ring-border/40"
            style={{ background: `color-mix(in oklch, ${accent} 16%, transparent)` }}
          >
            {createElement(collapsed ? Lucide.Folder : Lucide.FolderOpen, {
              className: "size-4",
              style: { color: accent },
              "aria-hidden": true,
            })}
          </span>
          <span className="flex-1 truncate text-left text-sm font-medium text-foreground/90 group-hover:text-foreground">
            {name}
          </span>
          <Lucide.ChevronDown
            className={cn(
              "size-4 shrink-0 text-muted-foreground transition-transform duration-200",
              collapsed && "-rotate-90",
            )}
            aria-hidden
          />
        </button>

        {!collapsed &&
          (folderId ? (
            <SortableContext items={companies.map((c) => innerId(folderId, c._id))}>
              <div className="flex flex-col gap-0.5 pl-3">
                {companies.map((c) => (
                  <InnerServerItem
                    key={String(c._id)}
                    company={c}
                    folderId={folderId}
                    active={c._id === activeCompanyId}
                    expanded
                  />
                ))}
              </div>
            </SortableContext>
          ) : (
            <div className="flex flex-col gap-0.5 pl-3">
              {companies.map((c) => (
                <ServerRailItem
                  key={String(c._id)}
                  company={c}
                  active={c._id === activeCompanyId}
                  unread={c.unread}
                  expanded
                  nested
                />
              ))}
            </div>
          ))}
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col items-center gap-2">
      {/* Folder square (collapsed = 2×2 preview; expanded = open chevron tile) */}
      <RailTooltip label={name}>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          aria-label={`${name} folder`}
          className="group relative flex size-12 items-center justify-center rounded-[22px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <PillIndicator
            active={containsActive && collapsed}
            hasUnread={collapsed && childUnread}
          />
          <span
            className={cn(
              "grid size-full place-items-center overflow-hidden rounded-[22px] p-1.5 transition-all duration-200 group-hover:rounded-2xl",
              collapsed
                ? "ring-1 ring-border/40 group-hover:ring-primary/40"
                : "ring-1 ring-primary/30",
            )}
            style={{
              background: `color-mix(in oklch, ${accent} 16%, transparent)`,
            }}
          >
            {collapsed ? (
              <span className="grid size-full grid-cols-2 grid-rows-2 gap-0.5">
                {companies.slice(0, 4).map((c) => (
                  <span
                    key={String(c._id)}
                    className="flex items-center justify-center rounded-[5px] bg-background/70 text-[7px] font-bold text-foreground/80"
                  >
                    {initialsOf(c.name).slice(0, 1)}
                  </span>
                ))}
              </span>
            ) : (
              <Lucide.FolderOpen
                className="size-5"
                style={{ color: accent }}
                aria-hidden
              />
            )}
          </span>
        </button>
      </RailTooltip>

      {/* Expanded children — each inner server is independently draggable
          (out to top-level, into another folder, or reordered) when the folder
          id is known. The wrapper itself never captures the drag so pointer
          events reach the inner pills. */}
      {!collapsed &&
        (folderId ? (
          <SortableContext items={companies.map((c) => innerId(folderId, c._id))}>
            <div
              className="flex w-full flex-col items-center gap-2 rounded-2xl py-1.5"
              style={{
                background: `color-mix(in oklch, ${accent} 8%, transparent)`,
              }}
            >
              {companies.map((c) => (
                <InnerServerItem
                  key={String(c._id)}
                  company={c}
                  folderId={folderId}
                  active={c._id === activeCompanyId}
                />
              ))}
            </div>
          </SortableContext>
        ) : (
          <div
            className="flex w-full flex-col items-center gap-2 rounded-2xl py-1.5"
            style={{ background: `color-mix(in oklch, ${accent} 8%, transparent)` }}
          >
            {companies.map((c) => (
              <ServerRailItem
                key={String(c._id)}
                company={c}
                active={c._id === activeCompanyId}
                unread={c.unread}
                nested
              />
            ))}
          </div>
        ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// InnerServerItem — a server pill inside an expanded folder, made independently
// draggable via useSortable. The drag listeners sit on a wrapper around the
// pill; the PointerSensor's 6px activation distance (configured on the parent
// DndContext) means a quick tap still navigates the Link, while a real drag
// pops the server out / reorders it.
// ---------------------------------------------------------------------------

export function InnerServerItem({
  company,
  folderId,
  active,
  expanded = false,
}: {
  company: RailCompany;
  folderId: Id<"serverFolders">;
  active: boolean;
  /** Render as a labelled row for the expanded rail. */
  expanded?: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: innerId(folderId, company._id) });

  const style: React.CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      className="cursor-grab touch-none active:cursor-grabbing"
    >
      <ServerRailItem
        company={company}
        active={active}
        unread={company.unread}
        expanded={expanded}
        nested
      />
    </div>
  );
}
