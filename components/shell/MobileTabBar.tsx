"use client";

import { createElement, useState } from "react";
import {
  useParams,
  useSearchParams,
  useRouter,
  usePathname,
} from "next/navigation";
import Link from "next/link";
import { useQuery } from "convex/react";
import * as Lucide from "lucide-react";
import { motion } from "motion/react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { useUIStore } from "@/lib/store";
import { SPRING_SMOOTH } from "@/lib/motion";
import {
  canAccessCompanyView,
  isCompanyView,
  type CompanyView,
} from "@/lib/company-view-access";
import {
  GLOBAL_DESTINATIONS,
  isAgentManagementDestination,
  isDestinationActive,
  isServerManagementDestination,
  navIcon,
  type GlobalDestination,
} from "@/components/shell/PrimaryNav";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";

type IconName = keyof typeof Lucide;

type CompanyDestination = {
  view: CompanyView;
  label: string;
  icon: IconName;
  description: string;
};

const COMPANY_DOCK_VIEWS: CompanyDestination[] = [
  {
    view: "room",
    label: "Rooms",
    icon: "Hash",
    description: "Browse channels and conversations.",
  },
  {
    view: "command",
    label: "Command",
    icon: "Orbit",
    description: "Open the server command map.",
  },
  {
    view: "tasks",
    label: "Tasks",
    icon: "ListTodo",
    description: "Manage the server work queue.",
  },
];

const COMPANY_MANAGEMENT_VIEWS: CompanyDestination[] = [
  {
    view: "agents",
    label: "Agent Builder",
    icon: "Bot",
    description: "Create and configure this server's AI crew.",
  },
  {
    view: "integrations",
    label: "Integrations",
    icon: "Workflow",
    description: "Connect tools, automations, and credentials.",
  },
  {
    view: "traces",
    label: "Traces",
    icon: "Activity",
    description: "Review agent runs and system telemetry.",
  },
  {
    view: "settings",
    label: "Server Settings",
    icon: "Settings",
    description: "Manage roles, members, and server preferences.",
  },
];

const GLOBAL_TAB_LABELS: Record<string, string> = {
  "command-center": "Home",
  dms: "DMs",
  discover: "Discover",
  calendar: "Calendar",
};

const GLOBAL_PRIMARY = GLOBAL_DESTINATIONS.filter(
  (destination) => destination.key in GLOBAL_TAB_LABELS,
);

const GLOBAL_OVERFLOW = GLOBAL_DESTINATIONS.filter(
  (destination) => !(destination.key in GLOBAL_TAB_LABELS),
);

const COMPANY_GLOBAL_KEYS = new Set([
  "command-center",
  "discover",
  "calendar",
  "notifications",
  "settings",
]);

const DESTINATION_DESCRIPTIONS: Record<string, string> = {
  "command-center": "See every server and active crew.",
  dms: "Jump into your direct conversations.",
  discover: "Find communities and people.",
  calendar: "Review meetings and scheduled events.",
  notifications: "Catch up on mentions and activity.",
  approvals: "Review actions waiting for your decision.",
  agents: "Manage AI crews across your servers.",
  workflows: "Build and monitor automations.",
  integrations: "Connect workspace tools and providers.",
  "agent-builder": "Create and configure agents.",
  analytics: "Review workspace performance.",
  settings: "Update your profile and app preferences.",
  admin: "Open the SYMDash administration console.",
};

const SAFE_AREA_STYLE: React.CSSProperties = {
  paddingBottom: "env(safe-area-inset-bottom)",
};

function resolveIcon(icon: IconName) {
  return (
    (Lucide[icon] as React.ComponentType<{ className?: string }>) ??
    Lucide.Circle
  );
}

function DockButton({
  label,
  icon,
  active,
  onClick,
  hasPopup,
  expanded,
}: {
  label: string;
  icon: IconName;
  active: boolean;
  onClick: () => void;
  hasPopup?: "dialog";
  expanded?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      aria-label={label}
      aria-haspopup={hasPopup}
      aria-expanded={hasPopup ? expanded : undefined}
      className={cn(
        "relative flex min-h-14 flex-1 flex-col items-center justify-center gap-1 rounded-2xl px-1 py-1.5 text-muted-foreground transition-colors duration-150 select-none",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
        active && "text-primary",
      )}
    >
      {active && (
        <motion.span
          layoutId="mobile-dock-active"
          className="absolute inset-x-1 inset-y-1 -z-10 rounded-2xl bg-primary/14 ring-1 ring-primary/30 shadow-[0_0_24px_-10px_var(--glow)]"
          transition={SPRING_SMOOTH}
        />
      )}
      {createElement(resolveIcon(icon), { className: "size-5" })}
      <span className="text-[10px] font-semibold leading-none tracking-tight">
        {label}
      </span>
    </button>
  );
}

function DockLink({
  destination,
  label,
  active,
  onClick,
}: {
  destination: GlobalDestination;
  label: string;
  active: boolean;
  onClick?: () => void;
}) {
  return (
    <Link
      href={destination.href}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      aria-label={destination.label}
      className={cn(
        "relative flex min-h-14 flex-1 flex-col items-center justify-center gap-1 rounded-2xl px-1 py-1.5 text-muted-foreground transition-colors duration-150",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
        active && "text-primary",
      )}
    >
      {active && (
        <motion.span
          layoutId="mobile-dock-active"
          className="absolute inset-x-1 inset-y-1 -z-10 rounded-2xl bg-primary/14 ring-1 ring-primary/30 shadow-[0_0_24px_-10px_var(--glow)]"
          transition={SPRING_SMOOTH}
        />
      )}
      {createElement(navIcon(destination.icon), { className: "size-5" })}
      <span className="text-[10px] font-semibold leading-none tracking-tight">
        {label}
      </span>
    </Link>
  );
}

function MenuSection({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-1.5">
      <p className="px-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground/70">
        {label}
      </p>
      <div className="overflow-hidden rounded-2xl border border-border/60 bg-muted/15">
        {children}
      </div>
    </section>
  );
}

function MenuRow({
  label,
  description,
  icon,
  active,
  onClick,
  href,
}: {
  label: string;
  description: string;
  icon: IconName;
  active?: boolean;
  onClick?: () => void;
  href?: string;
}) {
  const className = cn(
    "group flex min-h-[4.25rem] w-full items-center gap-3 border-b border-border/45 px-3 py-2.5 text-left transition-colors last:border-b-0",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
    active
      ? "bg-primary/10 text-foreground"
      : "text-foreground hover:bg-muted/35",
  );
  const content = (
    <>
      <span
        className={cn(
          "flex size-10 shrink-0 items-center justify-center rounded-xl ring-1",
          active
            ? "bg-primary/15 text-primary ring-primary/30"
            : "bg-background/45 text-muted-foreground ring-border/60 group-hover:text-foreground",
        )}
      >
        {createElement(resolveIcon(icon), { className: "size-[18px]" })}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{label}</span>
        <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">
          {description}
        </span>
      </span>
      <Lucide.ChevronRight className="size-4 shrink-0 text-muted-foreground/55" />
    </>
  );

  return href ? (
    <Link href={href} onClick={onClick} className={className}>
      {content}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={className}>
      {content}
    </button>
  );
}

/**
 * Mobile thumb dock. Server routes keep everyday chat and Command close while
 * moving role-gated management into a grouped sheet. Global routes use four
 * stable destinations plus the same grouped overflow treatment.
 */
export function MobileTabBar() {
  const params = useParams();
  const pathname = usePathname() ?? "";
  const searchParams = useSearchParams();
  const router = useRouter();
  const {
    navDrawerOpen,
    setNavDrawerOpen,
    setMobileCompanyChannelsOpen,
  } = useUIStore();

  const viewer = useQuery(api.users.viewer);
  const isAdmin = viewer?.isAdmin ?? false;
  const companyId =
    (params?.companyId as Id<"companies"> | undefined) ?? undefined;
  const company = useQuery(
    api.companies.get,
    companyId ? { companyId } : "skip",
  );
  const requestedView = searchParams.get("view");
  const currentView: CompanyView = isCompanyView(requestedView)
    ? requestedView
    : "room";
  const manageableCompanies = useQuery(
    api.agentBuilder.listManageableCompanies,
  );
  const managedCompanies = useQuery(api.roles.listManagedCompanies);
  const companyRole = useQuery(
    api.roles.myRoleSummary,
    companyId ? { companyId } : "skip",
  );
  const canManageAnyAgents = (manageableCompanies?.length ?? 0) > 0;
  const canManageAnyServer = (managedCompanies?.length ?? 0) > 0;
  const canManageCompany = companyRole?.canManage ?? false;
  const canManageCompanyAgents = companyRole?.canManageAgents ?? false;

  const [moreOpen, setMoreOpen] = useState(false);
  const [globalMoreOpen, setGlobalMoreOpen] = useState(false);

  const filterGlobalDestination = (destination: GlobalDestination) =>
    (!destination.adminOnly || isAdmin) &&
    (!isAgentManagementDestination(destination.key) || canManageAnyAgents) &&
    (!isServerManagementDestination(destination.key) || canManageAnyServer);

  const globalOverflow = GLOBAL_OVERFLOW.filter(filterGlobalDestination);
  const companyDockViews = COMPANY_DOCK_VIEWS.filter((item) =>
    canAccessCompanyView(item.view, {
      canManage: canManageCompany,
      canManageAgents: canManageCompanyAgents,
    }),
  );
  const companyManagementViews = COMPANY_MANAGEMENT_VIEWS.filter((item) =>
    canAccessCompanyView(item.view, {
      canManage: canManageCompany,
      canManageAgents: canManageCompanyAgents,
    }),
  );
  const companyGlobalLinks = GLOBAL_DESTINATIONS.filter(
    (destination) =>
      COMPANY_GLOBAL_KEYS.has(destination.key) &&
      filterGlobalDestination(destination),
  );
  const globalOverflowActive = globalOverflow.some((destination) =>
    isDestinationActive(destination.href, pathname),
  );
  const companyOverflowActive = companyManagementViews.some(
    (destination) => destination.view === currentView,
  );
  const dmsDestination = GLOBAL_DESTINATIONS.find(
    (destination) => destination.key === "dms",
  );

  function goToView(view: CompanyView) {
    if (!companyId) return;
    if (
      !canAccessCompanyView(view, {
        canManage: canManageCompany,
        canManageAgents: canManageCompanyAgents,
      })
    ) {
      return;
    }

    setMobileCompanyChannelsOpen(view === "room");
    router.push(`/company/${companyId}?view=${view}`);
  }

  return (
    <>
      <nav
        aria-label={companyId ? "Company navigation" : "Primary navigation"}
        style={SAFE_AREA_STYLE}
        className={cn(
          "mobile-bottom-dock brushed fixed inset-x-0 bottom-0 z-[var(--z-chrome)] flex h-[calc(4rem+env(safe-area-inset-bottom))] items-stretch gap-0.5 border-t border-border/55 px-2 pt-1 md:hidden",
          "shadow-[0_-10px_35px_-20px_rgba(0,0,0,0.95)] backdrop-blur-xl",
          navDrawerOpen && "pointer-events-none opacity-0",
        )}
      >
        {companyId ? (
          <>
            {companyDockViews.map((destination) => (
              <DockButton
                key={destination.view}
                label={destination.label}
                icon={destination.icon}
                active={currentView === destination.view}
                onClick={() => goToView(destination.view)}
              />
            ))}
            {dmsDestination && (
              <DockLink
                destination={dmsDestination}
                label="DMs"
                active={false}
                onClick={() => setMobileCompanyChannelsOpen(false)}
              />
            )}
            <DockButton
              label="More"
              icon="Ellipsis"
              active={companyOverflowActive}
              hasPopup="dialog"
              expanded={moreOpen}
              onClick={() => setMoreOpen(true)}
            />
          </>
        ) : (
          <>
            {GLOBAL_PRIMARY.map((destination) => (
              <DockLink
                key={destination.key}
                destination={destination}
                label={GLOBAL_TAB_LABELS[destination.key] ?? destination.label}
                active={isDestinationActive(destination.href, pathname)}
              />
            ))}
            {globalOverflow.length > 0 && (
              <DockButton
                label="More"
                icon="Ellipsis"
                active={globalOverflowActive}
                hasPopup="dialog"
                expanded={globalMoreOpen}
                onClick={() => setGlobalMoreOpen(true)}
              />
            )}
          </>
        )}
      </nav>

      <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetContent
          side="bottom"
          className="max-h-[82dvh] gap-0 overflow-hidden rounded-t-[1.75rem] border-t border-primary/15 p-0 md:hidden"
          style={SAFE_AREA_STYLE}
        >
          <SheetHeader className="border-b border-border/45 px-5 pb-4 pt-5 text-left">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-primary/80">
              {company?.name ?? "Server"}
            </p>
            <SheetTitle>Server & app</SheetTitle>
            <SheetDescription>
              Everything else, organized around what you can access.
            </SheetDescription>
          </SheetHeader>
          <div className="space-y-5 overflow-y-auto overscroll-contain px-3 pb-6 pt-4">
            {companyManagementViews.length > 0 && (
              <MenuSection label="Manage server">
                {companyManagementViews.map((destination) => (
                  <MenuRow
                    key={destination.view}
                    label={destination.label}
                    description={destination.description}
                    icon={destination.icon}
                    active={currentView === destination.view}
                    onClick={() => {
                      goToView(destination.view);
                      setMoreOpen(false);
                    }}
                  />
                ))}
              </MenuSection>
            )}

            <MenuSection label="Navigate">
              <MenuRow
                label="Servers & channels"
                description="Switch communities or jump to another conversation."
                icon="PanelLeft"
                onClick={() => {
                  setMoreOpen(false);
                  setNavDrawerOpen(true);
                }}
              />
              {companyGlobalLinks.map((destination) => (
                <MenuRow
                  key={destination.key}
                  label={
                    destination.key === "command-center"
                      ? "All servers"
                      : destination.label
                  }
                  description={
                    DESTINATION_DESCRIPTIONS[destination.key] ??
                    "Open this SYMDash destination."
                  }
                  icon={destination.icon as IconName}
                  href={destination.href}
                  onClick={() => setMoreOpen(false)}
                />
              ))}
            </MenuSection>
          </div>
        </SheetContent>
      </Sheet>

      <Sheet open={globalMoreOpen} onOpenChange={setGlobalMoreOpen}>
        <SheetContent
          side="bottom"
          className="max-h-[82dvh] gap-0 overflow-hidden rounded-t-[1.75rem] border-t border-primary/15 p-0 md:hidden"
          style={SAFE_AREA_STYLE}
        >
          <SheetHeader className="border-b border-border/45 px-5 pb-4 pt-5 text-left">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-primary/80">
              SYMDash
            </p>
            <SheetTitle>More</SheetTitle>
            <SheetDescription>
              Workspace tools and account controls.
            </SheetDescription>
          </SheetHeader>
          <div className="space-y-5 overflow-y-auto overscroll-contain px-3 pb-6 pt-4">
            <MenuSection label="Workspace">
              {globalOverflow
                .filter(
                  (destination) =>
                    destination.key !== "settings" &&
                    destination.key !== "admin",
                )
                .map((destination) => (
                  <MenuRow
                    key={destination.key}
                    label={destination.label}
                    description={
                      DESTINATION_DESCRIPTIONS[destination.key] ??
                      "Open this workspace tool."
                    }
                    icon={destination.icon as IconName}
                    active={isDestinationActive(destination.href, pathname)}
                    href={destination.href}
                    onClick={() => setGlobalMoreOpen(false)}
                  />
                ))}
            </MenuSection>

            <MenuSection label="Account">
              {globalOverflow
                .filter(
                  (destination) =>
                    destination.key === "settings" ||
                    destination.key === "admin",
                )
                .map((destination) => (
                  <MenuRow
                    key={destination.key}
                    label={destination.label}
                    description={
                      DESTINATION_DESCRIPTIONS[destination.key] ??
                      "Open account controls."
                    }
                    icon={destination.icon as IconName}
                    active={isDestinationActive(destination.href, pathname)}
                    href={destination.href}
                    onClick={() => setGlobalMoreOpen(false)}
                  />
                ))}
            </MenuSection>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
