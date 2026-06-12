"use client";

import { useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import { signOut } from "@/lib/auth/actions";
import { Settings, LogOut } from "lucide-react";

import { api } from "@/convex/_generated/api";
import { cn } from "@/lib/utils";
import { agentHue } from "@/components/chat/types";
import { useVoice } from "@/components/voice/VoiceProvider";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

// ---------------------------------------------------------------------------
// UserArea — the Discord-style bottom user panel for the sidebars.
//
// Shows the viewer's avatar + display name + status with quick Settings and
// Sign-out controls. The green "Voice Connected" panel (status + call controls)
// is a SEPARATE component (<VoiceConnectedPanel>) mounted above the channel
// sidebar's footer tool row, so it never crowds this identity row. Rendered at
// the foot of HomeSidebar + ChannelSidebar. Self-contained.
// ---------------------------------------------------------------------------

export function UserArea({ className }: { className?: string }) {
  const viewer = useQuery(api.users.viewer);
  const router = useRouter();
  const [_isPending, startTransition] = useTransition();
  const { activeTarget, activeRoomName, connected, connecting } = useVoice();

  const displayName =
    viewer?.profile?.displayName ||
    (viewer?.user as { name?: string } | null)?.name ||
    viewer?.email ||
    "You";
  const avatarUrl = viewer?.profile?.avatarUrl ?? null;
  const hue = agentHue(String(viewer?.userId ?? "you"));

  const inVoice = Boolean(activeTarget) && (connected || connecting);

  function handleSignOut() {
    startTransition(async () => {
      await signOut();
      router.replace("/");
    });
  }

  return (
    <div className={cn("border-t border-border/60", className)}>
      {/* Identity + quick actions */}
      <div className="flex items-center gap-1 px-2 py-2">
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1.5 py-1">
          <span
            aria-hidden
            className="relative flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full text-xs font-semibold"
            style={{
              background: avatarUrl
                ? undefined
                : `color-mix(in oklch, ${hue} 22%, transparent)`,
              color: hue,
              border: `1px solid color-mix(in oklch, ${hue} 45%, transparent)`,
              boxShadow: `0 0 10px color-mix(in oklch, ${hue} 30%, transparent)`,
            }}
          >
            {avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={avatarUrl} alt="" className="size-full object-cover" />
            ) : (
              displayName.charAt(0).toUpperCase()
            )}
            <span
              aria-hidden
              className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full bg-emerald-400 ring-2 ring-background"
            />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-foreground">
              {displayName}
            </span>
            <span className="block truncate text-[11px] text-muted-foreground">
              {inVoice ? activeRoomName ?? "In voice" : "Online"}
            </span>
          </span>
        </div>

        <Tooltip>
          <TooltipTrigger asChild>
            <Link
              href="/settings"
              aria-label="Settings"
              className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
            >
              <Settings className="size-4" />
            </Link>
          </TooltipTrigger>
          <TooltipContent side="top" className="glass-panel border-primary/20 text-xs">
            Settings
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={handleSignOut}
              aria-label="Sign out"
              className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
            >
              <LogOut className="size-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" className="glass-panel border-primary/20 text-xs">
            Sign out
          </TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
}

export default UserArea;
