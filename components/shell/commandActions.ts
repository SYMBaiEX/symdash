import type { LucideIcon } from "lucide-react";
import {
  Rocket,
  MessageCircle,
  Compass,
  Calendar,
  Bell,
  ShieldAlert,
  Users,
  GitBranch,
  Settings,
  Workflow,
  Bot,
  BarChart3,
  ShieldCheck,
  LayoutGrid,
  Hash,
  ListTodo,
  Activity,
} from "lucide-react";

// ---------------------------------------------------------------------------
// commandActions — the static portion of the Cmd+K registry.
//
// These are the destinations that don't depend on live Convex data: the global
// app routes (mirroring PrimaryNav's GLOBAL_DESTINATIONS) and the in-company
// shell views (mirroring the company page's ShellView union + the channel
// sidebar's FOOTER_TOOLS). Live entries — rail servers, channels, agents,
// tasks — are assembled inside CommandMenu from the existing Convex queries.
//
// Keeping the static registry here (a) keeps the component lean, and (b) gives
// one obvious place to keep the palette in lock-step with the real IA when
// routes change. There is intentionally NO "upgrades" view: it was removed from
// the company shell, so it must never reappear in the palette.
// ---------------------------------------------------------------------------

/** A global (cross-company) destination — a real Next.js route. */
export type GlobalNavItem = {
  key: string;
  href: string;
  label: string;
  /** Extra search aliases so e.g. "search inbox" finds Direct Messages. */
  keywords: string;
  icon: LucideIcon;
  /** Tint for the leading icon (matches the rail / sidebar accents). */
  tint: string;
  /** Only surface for workspace admins. */
  adminOnly?: boolean;
  /** Only surface when the viewer can manage agents on at least one server. */
  agentManagementOnly?: boolean;
  /** Only surface when the viewer owns/administers at least one server. */
  serverManagementOnly?: boolean;
};

/**
 * Global app destinations, in palette order. Mirrors PrimaryNav's
 * GLOBAL_DESTINATIONS (the source of truth for the rail), re-expressed as
 * palette rows with search keywords + icon tints. Admin is gated at render time
 * by the viewer's `isAdmin` flag.
 */
export const GLOBAL_NAV_ITEMS: GlobalNavItem[] = [
  {
    key: "command-center",
    href: "/command-center",
    label: "Command Center",
    keywords: "home dashboard overview hq center",
    icon: Rocket,
    tint: "text-primary",
  },
  {
    key: "dms",
    href: "/dms",
    label: "Direct Messages",
    keywords: "dm dms inbox chats messages agents",
    icon: MessageCircle,
    tint: "text-primary",
  },
  {
    key: "discover",
    href: "/discover",
    label: "Discover",
    keywords: "discover explore directory public servers join",
    icon: Compass,
    tint: "text-cyan-400",
  },
  {
    key: "calendar",
    href: "/calendar",
    label: "Calendar",
    keywords: "calendar schedule events meetings agenda",
    icon: Calendar,
    tint: "text-cyan-400",
  },
  {
    key: "notifications",
    href: "/notifications",
    label: "Notifications",
    keywords: "notifications alerts inbox history unread",
    icon: Bell,
    tint: "text-primary",
  },
  {
    key: "approvals",
    href: "/approvals",
    label: "Approvals",
    keywords: "approvals inbox review pending agent requests decisions",
    icon: ShieldAlert,
    tint: "text-amber-400",
  },
  {
    key: "agents",
    href: "/agents",
    label: "Agents",
    keywords: "agents crew roster index all agents workspace",
    icon: Users,
    tint: "text-violet-400",
    agentManagementOnly: true,
  },
  {
    key: "workflows",
    href: "/workflows",
    label: "Workflows",
    keywords: "workflows automation runs pipeline builder",
    icon: GitBranch,
    tint: "text-cyan-400",
    serverManagementOnly: true,
  },
  {
    key: "integrations",
    href: "/integrations",
    label: "Integrations & Automations",
    keywords: "integrations automations workflows connections runs",
    icon: Workflow,
    tint: "text-cyan-400",
  },
  {
    key: "agent-builder",
    href: "/agents/builder",
    label: "Agent Builder",
    keywords: "agent builder crew roster create agent",
    icon: Bot,
    tint: "text-violet-400",
    agentManagementOnly: true,
  },
  {
    key: "analytics",
    href: "/analytics",
    label: "Analytics",
    keywords: "analytics insights metrics reports charts",
    icon: BarChart3,
    tint: "text-amber-400",
  },
  {
    key: "settings",
    href: "/settings",
    label: "Settings",
    keywords: "settings preferences account profile workspace",
    icon: Settings,
    tint: "text-muted-foreground",
  },
  {
    key: "admin",
    href: "/admin",
    label: "Admin",
    keywords: "admin moderation console superuser",
    icon: ShieldCheck,
    tint: "text-amber-400",
    adminOnly: true,
  },
];

/** The in-company shell views the palette can deep-link to (`?view=`). */
export type CompanyViewItem = {
  /** The `?view=` value the company page routes between. */
  view: "command" | "room" | "tasks" | "agents" | "integrations" | "traces" | "settings";
  label: string;
  keywords: string;
  icon: LucideIcon;
  tint: string;
  agentManagementOnly?: boolean;
  serverAdminOnly?: boolean;
};

/**
 * In-company views, mirroring the company page's ShellView union + the channel
 * sidebar's pinned Command Center and FOOTER_TOOLS. `room` deep-links to the
 * channel surface (Channels). "upgrades" was removed and is intentionally
 * absent.
 */
export const COMPANY_VIEW_ITEMS: CompanyViewItem[] = [
  {
    view: "command",
    label: "Command Center",
    keywords: "command center graph node map overview",
    icon: LayoutGrid,
    tint: "text-primary",
  },
  {
    view: "room",
    label: "Channels",
    keywords: "channels chat rooms general messages",
    icon: Hash,
    tint: "text-primary",
  },
  {
    view: "tasks",
    label: "Tasks",
    keywords: "tasks board work queue",
    icon: ListTodo,
    tint: "text-primary",
    serverAdminOnly: true,
  },
  {
    view: "agents",
    label: "Agents",
    keywords: "agents crew builder roster",
    icon: Bot,
    tint: "text-violet-400",
    agentManagementOnly: true,
  },
  {
    view: "integrations",
    label: "Integrations",
    keywords: "integrations automations workflows runs",
    icon: Workflow,
    tint: "text-cyan-400",
    serverAdminOnly: true,
  },
  {
    view: "traces",
    label: "Traces",
    keywords: "traces telemetry debug observability logs",
    icon: Activity,
    tint: "text-emerald-400",
    serverAdminOnly: true,
  },
  {
    view: "settings",
    label: "Server Settings",
    keywords: "server settings roles members permissions",
    icon: Settings,
    tint: "text-muted-foreground",
    serverAdminOnly: true,
  },
];

/**
 * Flatten a `nav.listRailLayout` result into a single ordered list of servers
 * (folders expanded inline, top-level servers interleaved). The palette is flat
 * search, so folder grouping doesn't matter — we just want every reachable
 * company once, in rail order. Resilient to the loading (`undefined`) state.
 *
 * Generic over the company shape so the caller keeps the branded `Id` type on
 * `_id` (the layout's `CompanyLite._id` is `Id<"companies">`), which the palette
 * relies on for active-server matching and route building.
 */
export function flattenRailServers<
  TCompany extends { _id: string; name: string; status: string; unread: boolean },
>(
  layout:
    | {
        entries: Array<
          | { type: "folder"; companies: TCompany[] }
          | { type: "company"; company: TCompany }
        >;
      }
    | undefined
    | null,
): TCompany[] {
  if (!layout?.entries) return [];
  const out: TCompany[] = [];
  const seen = new Set<string>();
  for (const entry of layout.entries) {
    if (entry.type === "folder") {
      for (const c of entry.companies) {
        if (seen.has(String(c._id))) continue;
        seen.add(String(c._id));
        out.push(c);
      }
    } else {
      if (seen.has(String(entry.company._id))) continue;
      seen.add(String(entry.company._id));
      out.push(entry.company);
    }
  }
  return out;
}
