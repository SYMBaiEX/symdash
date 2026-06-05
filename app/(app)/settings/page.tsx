"use client";

import { useState, useEffect } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useAuthActions } from "@convex-dev/auth/react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { motion } from "motion/react";
import * as Lucide from "lucide-react";

import { CompanySidebar } from "@/components/shell/CompanySidebar";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";

// ---------------------------------------------------------------------------
// Section wrapper
// ---------------------------------------------------------------------------

function SettingsSection({
  icon,
  title,
  description,
  children,
  delay = 0,
}: {
  icon: React.ReactNode;
  title: string;
  description?: string;
  children: React.ReactNode;
  delay?: number;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, delay, ease: "easeOut" }}
    >
      <Card className="bg-card border-border rounded-xl">
        <CardHeader className="pb-3 pt-5 px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 border border-primary/20">
              {icon}
            </div>
            <div>
              <h2 className="font-heading text-sm font-semibold text-foreground">
                {title}
              </h2>
              {description && (
                <p className="text-xs text-muted-foreground mt-0.5">
                  {description}
                </p>
              )}
            </div>
          </div>
        </CardHeader>
        <Separator className="opacity-40 mx-6 w-auto" />
        <CardContent className="px-6 py-5">{children}</CardContent>
      </Card>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// Profile section
// ---------------------------------------------------------------------------

function ProfileSection() {
  const viewer = useQuery(api.users.viewer);
  const updateProfile = useMutation(api.users.updateProfile);

  const [displayName, setDisplayName] = useState("");
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  // Sync initial value from viewer
  useEffect(() => {
    if (viewer?.profile?.displayName) {
      setDisplayName(viewer.profile.displayName);
    }
  }, [viewer?.profile?.displayName]);

  async function handleSave() {
    if (!dirty) return;
    setSaving(true);
    try {
      await updateProfile({ displayName: displayName.trim() || undefined });
      toast.success("Profile updated", {
        description: "Your display name has been saved.",
      });
      setDirty(false);
    } catch (err) {
      toast.error("Failed to update profile", {
        description: err instanceof Error ? err.message : "Unknown error",
      });
    } finally {
      setSaving(false);
    }
  }

  const initials = (displayName || "?")
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <SettingsSection
      icon={<Lucide.User className="h-4 w-4 text-primary" />}
      title="Profile"
      description="Your public identity across Space Case"
      delay={0.05}
    >
      {viewer === undefined ? (
        <div className="space-y-3">
          <Skeleton className="h-16 w-16 rounded-full" />
          <Skeleton className="h-9 w-full rounded-lg" />
          <Skeleton className="h-9 w-24 rounded-lg" />
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {/* Avatar preview */}
          <div className="flex items-center gap-4">
            <Avatar className="h-14 w-14 ring-2 ring-border">
              <AvatarFallback className="bg-primary/15 text-primary font-bold text-lg">
                {initials}
              </AvatarFallback>
            </Avatar>
            <div className="flex flex-col gap-0.5">
              <span className="text-sm font-medium text-foreground">
                {displayName || <span className="text-muted-foreground italic">No name set</span>}
              </span>
              {viewer?.user?.email && (
                <span className="text-xs text-muted-foreground">{viewer.user.email}</span>
              )}
            </div>
          </div>

          {/* Display name field */}
          <div className="grid gap-2">
            <Label htmlFor="display-name" className="text-xs uppercase tracking-wide text-muted-foreground font-medium">
              Display Name
            </Label>
            <Input
              id="display-name"
              value={displayName}
              onChange={(e) => {
                setDisplayName(e.target.value);
                setDirty(true);
              }}
              placeholder="Your display name"
              className="bg-muted/40 border-border/60 focus:border-primary/40 focus:ring-primary/20 h-9 text-sm"
            />
          </div>

          <div className="flex justify-end">
            <Button
              onClick={handleSave}
              disabled={!dirty || saving}
              size="sm"
              className="gap-2 bg-primary text-primary-foreground hover:bg-primary/90 h-8 px-4 text-xs"
            >
              {saving ? (
                <Lucide.Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Lucide.Check className="h-3.5 w-3.5" />
              )}
              {saving ? "Saving…" : "Save changes"}
            </Button>
          </div>
        </div>
      )}
    </SettingsSection>
  );
}

// ---------------------------------------------------------------------------
// Workspace section
// ---------------------------------------------------------------------------

function WorkspaceSection() {
  const viewer = useQuery(api.users.viewer);
  const workspaces = useQuery(api.workspaces.list);

  const activeId = viewer?.activeWorkspaceId;
  const active = workspaces?.find((w) => w != null && w._id === activeId) ?? null;

  return (
    <SettingsSection
      icon={<Lucide.Building2 className="h-4 w-4 text-primary" />}
      title="Workspace"
      description="Your active workspace context"
      delay={0.1}
    >
      {workspaces === undefined ? (
        <div className="space-y-2">
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-10 w-full rounded-lg" />
        </div>
      ) : !active ? (
        <p className="text-sm text-muted-foreground">No workspace selected.</p>
      ) : (
        <div className="flex items-center justify-between gap-3 rounded-lg bg-muted/30 border border-border/60 px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 border border-primary/20">
              <Lucide.Rocket className="h-4 w-4 text-primary" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground truncate">
                {active.name}
              </p>
              <p className="text-[11px] text-muted-foreground font-mono truncate mt-0.5">
                {active._id}
              </p>
            </div>
          </div>
          <Badge
            variant="outline"
            className="text-[10px] px-2 py-0.5 uppercase tracking-wide border-emerald-500/30 bg-emerald-500/10 text-emerald-400 font-medium shrink-0"
          >
            Active
          </Badge>
        </div>
      )}

      {workspaces && workspaces.length > 1 && (
        <p className="text-xs text-muted-foreground mt-3">
          You have {workspaces.length} workspaces. Multi-workspace switching coming soon.
        </p>
      )}
    </SettingsSection>
  );
}

// ---------------------------------------------------------------------------
// Theme / appearance section
// ---------------------------------------------------------------------------

function AppearanceSection() {
  return (
    <SettingsSection
      icon={<Lucide.Palette className="h-4 w-4 text-primary" />}
      title="Appearance"
      description="Visual style and theming"
      delay={0.15}
    >
      <div className="flex items-center justify-between rounded-lg bg-muted/30 border border-border/60 px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 rounded-lg bg-background border border-border items-center justify-center">
            <Lucide.Moon className="h-4 w-4 text-violet-400" />
          </div>
          <div>
            <p className="text-sm font-medium text-foreground">Dark mode</p>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Space Case uses a premium dark theme by default
            </p>
          </div>
        </div>
        <Badge
          variant="outline"
          className="text-[10px] px-2 py-0.5 uppercase tracking-wide border-violet-500/30 bg-violet-500/10 text-violet-400 font-medium"
        >
          Default
        </Badge>
      </div>

      <p className="text-xs text-muted-foreground mt-3">
        Warm amber primary · Neon cyan & violet accents · Space cowboy theme.
        Full theme customization coming soon.
      </p>
    </SettingsSection>
  );
}

// ---------------------------------------------------------------------------
// Danger zone — sign out
// ---------------------------------------------------------------------------

function DangerZoneSection() {
  const { signOut } = useAuthActions();
  const router = useRouter();
  const [signing, setSigning] = useState(false);

  async function handleSignOut() {
    setSigning(true);
    try {
      await signOut();
      router.replace("/");
    } catch {
      setSigning(false);
      toast.error("Sign out failed");
    }
  }

  return (
    <SettingsSection
      icon={<Lucide.LogOut className="h-4 w-4 text-destructive" />}
      title="Account"
      description="Session and account actions"
      delay={0.2}
    >
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-foreground">Sign out</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            End your current session and return to the landing page.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={handleSignOut}
          disabled={signing}
          aria-label="Sign out of Space Case"
          className="gap-2 border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive hover:border-destructive/50 transition-colors h-8 px-4 text-xs shrink-0"
        >
          {signing ? (
            <Lucide.Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Lucide.LogOut className="h-3.5 w-3.5" />
          )}
          {signing ? "Signing out…" : "Sign out"}
        </Button>
      </div>
    </SettingsSection>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function SettingsPage() {
  return (
    <div className="flex flex-1 min-h-0 overflow-hidden w-full">
      {/* Sidebar — command-center context */}
      <CompanySidebar />

      {/* Main content */}
      <div className="flex flex-1 flex-col min-w-0 min-h-0 overflow-hidden">
        {/* Page header */}
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border/60 bg-card/60 px-6 backdrop-blur-sm">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 border border-primary/20">
              <Lucide.Settings className="h-3.5 w-3.5 text-primary" />
            </div>
            <div>
              <h1 className="font-heading text-sm font-semibold text-foreground leading-none">
                Settings
              </h1>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Profile, workspace, and preferences
              </p>
            </div>
          </div>
        </header>

        {/* Scrollable settings content */}
        <ScrollArea className="flex-1 min-h-0">
          <div className="max-w-2xl mx-auto px-6 py-8 space-y-5">
            <ProfileSection />
            <WorkspaceSection />
            <AppearanceSection />
            <DangerZoneSection />
          </div>
        </ScrollArea>
      </div>
    </div>
  );
}
