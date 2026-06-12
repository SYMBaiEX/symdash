"use client";

/**
 * ServerSettingsDialog — the legacy Discord-style "Server Settings" popup.
 *
 * A responsive shell (a centered Dialog on >=md, a right Sheet on mobile) with
 * three tabs:
 *   OVERVIEW — rename the server + upload/replace its icon (or set an iconUrl).
 *   MEMBERS  — list members, change each one's role, remove non-owners, invite.
 *   ROLES    — the full role manager.
 *
 * The full in-shell experience now lives in <ServerSettingsView />; this dialog
 * is kept for any entry point that still wants a quick popup. Both surfaces
 * render the SAME shared section components (components/company/SettingsSections)
 * so the rename / icon / member / role logic lives in exactly one place.
 *
 * ALL mutating controls are gated on api.roles.myRoleSummary.canManage — a
 * non-admin sees read-only content plus a "You need admin access" note.
 *
 * Props: { companyId, open, onOpenChange }. The dialog self-manages from the
 * channel sidebar (no navigation), and keys its body remount on `open` so the
 * form state resets cleanly without an effect.
 */

import * as React from "react";
import { useQuery } from "convex/react";
import { Settings, Users, Shield, Building2 } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  OverviewSection,
  MembersSection,
  RolesSection,
} from "@/components/company/SettingsSections";

// ---------------------------------------------------------------------------
// useIsDesktop — matchMedia gate (>=768px) for the Dialog/Sheet switch. Mounted
// guard avoids a hydration mismatch; defaults to desktop until measured.
// ---------------------------------------------------------------------------

function useIsDesktop() {
  const [isDesktop, setIsDesktop] = React.useState(true);
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(min-width: 768px)");
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return isDesktop;
}

export interface ServerSettingsDialogProps {
  companyId: Id<"companies">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ServerSettingsDialog({
  companyId,
  open,
  onOpenChange,
}: ServerSettingsDialogProps) {
  const isDesktop = useIsDesktop();

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          className="glass-panel flex max-h-[88vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl"
          showCloseButton
        >
          <DialogHeader className="border-b border-border/60 px-5 pb-4 pt-5 text-left">
            <DialogTitle className="flex items-center gap-2 font-heading text-base">
              <span className="flex size-7 items-center justify-center rounded-xl bg-primary/15 ring-1 ring-primary/25">
                <Settings className="size-3.5 text-primary" />
              </span>
              Server Settings
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Manage your server&apos;s identity, members, and roles.
            </DialogDescription>
          </DialogHeader>
          {open && <SettingsBody key={String(companyId)} companyId={companyId} />}
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="glass-panel flex w-full flex-col gap-0 p-0 sm:max-w-md"
      >
        <SheetHeader className="border-b border-border/60 px-5 pb-4 pt-5 text-left">
          <SheetTitle className="flex items-center gap-2 font-heading text-base">
            <span className="flex size-7 items-center justify-center rounded-xl bg-primary/15 ring-1 ring-primary/25">
              <Settings className="size-3.5 text-primary" />
            </span>
            Server Settings
          </SheetTitle>
          <SheetDescription className="text-xs text-muted-foreground">
            Manage your server&apos;s identity, members, and roles.
          </SheetDescription>
        </SheetHeader>
        {open && <SettingsBody key={String(companyId)} companyId={companyId} />}
      </SheetContent>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// SettingsBody — the tabbed content, mounted fresh on each open. Renders the
// SAME shared section components the full view uses.
// ---------------------------------------------------------------------------

function SettingsBody({ companyId }: { companyId: Id<"companies"> }) {
  const summary = useQuery(api.roles.myRoleSummary, { companyId });
  const canManage = summary?.canManage ?? false;

  return (
    <Tabs defaultValue="overview" className="flex min-h-0 flex-1 flex-col gap-0">
      <div className="px-5 pt-4">
        <TabsList className="w-full">
          <TabsTrigger value="overview">
            <Building2 className="size-3.5" aria-hidden />
            Overview
          </TabsTrigger>
          <TabsTrigger value="members">
            <Users className="size-3.5" aria-hidden />
            Members
          </TabsTrigger>
          <TabsTrigger value="roles">
            <Shield className="size-3.5" aria-hidden />
            Roles
          </TabsTrigger>
        </TabsList>
      </div>

      <TabsContent
        value="overview"
        className="min-h-0 flex-1 overflow-hidden data-[state=inactive]:hidden"
      >
        <ScrollArea className="h-full max-h-[60vh]">
          <div className="px-5 py-4">
            <OverviewSection companyId={companyId} canManage={canManage} />
          </div>
        </ScrollArea>
      </TabsContent>

      <TabsContent
        value="members"
        className="min-h-0 flex-1 overflow-hidden data-[state=inactive]:hidden"
      >
        <div className="flex h-full max-h-[60vh] flex-col px-5 py-4">
          <MembersSection companyId={companyId} canManage={canManage} />
        </div>
      </TabsContent>

      <TabsContent
        value="roles"
        className="min-h-0 flex-1 overflow-hidden data-[state=inactive]:hidden"
      >
        <div className="flex h-full max-h-[60vh] min-h-[20rem] flex-col px-5 py-4">
          <RolesSection companyId={companyId} />
        </div>
      </TabsContent>
    </Tabs>
  );
}

export default ServerSettingsDialog;
