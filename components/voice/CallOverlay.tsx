"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  GripVertical,
  User,
  Columns2,
  Columns3,
  Grid2x2,
  ChevronLeft,
  CornerUpLeft,
  Minimize2,
  Mic,
  MicOff,
  Video,
  VideoOff,
  ScreenShare,
  ScreenShareOff,
  PhoneOff,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { agentHue } from "@/components/chat/types";
import { useVoice, type VoiceParticipant } from "./VoiceProvider";

/**
 * CallOverlay — a persistent, app-layer video dock for the active call.
 *
 * Mounted once in the (app) layout (inside <VoiceProvider>) so it survives
 * navigation: join a voice channel or a DM/group call and the dock floats on
 * the right edge wherever you go. It is:
 *   • view-switchable — who's-talking (1×1), 2-up, 3-up, or 2×2 gallery
 *   • draggable vertically along the right edge (position persists)
 *   • collapsible to a small handle and re-openable
 *   • equipped with the core controls — camera, screen share, mute, leave
 *
 * The full <VoiceStage> still owns the rich in-page surface (captions, device
 * picker, summary); this is the lightweight always-there companion.
 */

type ViewMode = "speaker" | "two" | "three" | "quad";

const VIEWS: Record<
  ViewMode,
  { label: string; icon: React.ComponentType<{ className?: string }>; cols: number; count: number; w: number; h: number }
> = {
  speaker: { label: "Who's talking", icon: User, cols: 1, count: 1, w: 248, h: 140 },
  two: { label: "2 people", icon: Columns2, cols: 2, count: 2, w: 132, h: 80 },
  three: { label: "3 people", icon: Columns3, cols: 3, count: 3, w: 100, h: 64 },
  quad: { label: "Gallery", icon: Grid2x2, cols: 2, count: 4, w: 124, h: 72 },
};

const GAP = 6;
const STORAGE_KEY = "spacecase-call-overlay-y";

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

// ---------------------------------------------------------------------------
// Vertical edge-drag — keeps the dock pinned to the right edge, movable on Y.
// ---------------------------------------------------------------------------

function useEdgeDrag() {
  const ref = React.useRef<HTMLDivElement | null>(null);
  const [y, setY] = React.useState<number | null>(null);
  const [dragging, setDragging] = React.useState(false);
  const drag = React.useRef<{ offset: number; startY: number } | null>(null);
  const movedRef = React.useRef(false);

  const reclamp = React.useCallback(() => {
    setY((prev) => {
      if (prev == null || typeof window === "undefined") return prev;
      const h = ref.current?.offsetHeight ?? 0;
      return clamp(prev, 12, Math.max(12, window.innerHeight - h - 12));
    });
  }, []);

  // Restore the saved Y (or default to the upper third) once mounted.
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const saved = Number(window.localStorage.getItem(STORAGE_KEY));
    const h = ref.current?.offsetHeight ?? 220;
    const fallback = Math.round(window.innerHeight * 0.22);
    const start = Number.isFinite(saved) && saved > 0 ? saved : fallback;
    setY(clamp(start, 12, Math.max(12, window.innerHeight - h - 12)));
  }, []);

  React.useEffect(() => {
    window.addEventListener("resize", reclamp);
    return () => window.removeEventListener("resize", reclamp);
  }, [reclamp]);

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    drag.current = { offset: e.clientY - rect.top, startY: e.clientY };
    movedRef.current = false;
    setDragging(true);
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    if (Math.abs(e.clientY - drag.current.startY) > 4) movedRef.current = true;
    const h = ref.current?.offsetHeight ?? 0;
    const next = clamp(e.clientY - drag.current.offset, 12, Math.max(12, window.innerHeight - h - 12));
    setY(next);
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (!drag.current) return;
    drag.current = null;
    setDragging(false);
    (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
    setY((cur) => {
      if (cur != null && typeof window !== "undefined") {
        window.localStorage.setItem(STORAGE_KEY, String(cur));
      }
      return cur;
    });
  };

  return {
    ref,
    y,
    dragging,
    movedRef,
    handlers: { onPointerDown, onPointerMove, onPointerUp },
  };
}

// ---------------------------------------------------------------------------
// Tile — one participant's camera (mirrored, like the main stage) or avatar.
// ---------------------------------------------------------------------------

function OverlayVideo({ track }: { track: MediaStreamTrack }) {
  const ref = React.useRef<HTMLVideoElement | null>(null);
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = new MediaStream([track]);
    void el.play?.().catch(() => {});
    return () => {
      el.srcObject = null;
    };
  }, [track]);
  // Mirror the camera (cameras are flipped for self-view parity with the stage).
  return <video ref={ref} autoPlay playsInline muted className="size-full object-cover -scale-x-100" />;
}

function OverlayTile({ p, w, h }: { p: VoiceParticipant; w: number; h: number }) {
  const hue = agentHue(p.name);
  return (
    <div
      className="relative overflow-hidden rounded-lg bg-black"
      style={{
        width: w,
        height: h,
        boxShadow: p.isSpeaking
          ? `0 0 0 2px ${hue}`
          : "0 0 0 1px color-mix(in oklch, var(--border) 80%, transparent)",
      }}
    >
      {p.videoOn && p.videoTrack ? (
        <OverlayVideo track={p.videoTrack} />
      ) : (
        <div
          className="flex size-full items-center justify-center"
          style={{ background: `color-mix(in oklch, ${hue} 18%, var(--background))` }}
        >
          <span className="font-semibold leading-none" style={{ color: hue, fontSize: Math.round(h * 0.34) }}>
            {p.name.charAt(0).toUpperCase()}
          </span>
        </div>
      )}
      <span className="absolute bottom-0.5 left-0.5 flex max-w-[calc(100%-0.5rem)] items-center gap-0.5 rounded bg-black/55 px-1 py-px text-[10px] font-medium text-white">
        {p.isMuted && <MicOff className="size-2.5 shrink-0" aria-hidden />}
        <span className="truncate">{p.isLocal ? "You" : p.name}</span>
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// CallOverlay
// ---------------------------------------------------------------------------

export function CallOverlay() {
  const voice = useVoice();
  const router = useRouter();
  const [view, setView] = React.useState<ViewMode>("speaker");
  const [collapsed, setCollapsed] = React.useState(false);
  const { ref, y, dragging, movedRef, handlers } = useEdgeDrag();

  const connected = voice.connected && Boolean(voice.activeTarget);

  // Where this call came from — the button jumps back to that conversation.
  const origin = React.useMemo((): { href: string; label: string } | null => {
    const t = voice.activeTarget;
    if (!t) return null;
    if (t.scope === "room" && t.companyId) {
      return {
        href: `/company/${t.companyId}?view=room&room=${t.id}`,
        label: "Back to channel",
      };
    }
    if (t.scope === "dm") return { href: `/dms?thread=${t.id}`, label: "Back to DM" };
    if (t.scope === "group")
      return { href: `/dms?group=${t.id}`, label: "Back to group" };
    return null;
  }, [voice.activeTarget]);

  // Order participants so active speakers (then cameras-on) float to the front
  // of the fixed-size views; the active speaker also drives the 1×1 view.
  const ordered = React.useMemo(() => {
    return [...voice.participants].sort(
      (a, b) =>
        Number(b.isSpeaking) - Number(a.isSpeaking) ||
        Number(b.videoOn) - Number(a.videoOn),
    );
  }, [voice.participants]);

  if (!connected) return null;

  const cfg = VIEWS[view];
  const speaker =
    voice.participants.find((p) => p.isSpeaking) ??
    voice.participants.find((p) => !p.isLocal) ??
    voice.participants[0] ??
    null;
  const shown =
    view === "speaker"
      ? speaker
        ? [speaker]
        : []
      : ordered.slice(0, cfg.count);

  // --- Collapsed handle -----------------------------------------------------
  if (collapsed) {
    return (
      <div
        ref={ref}
        style={{ top: y ?? 96 }}
        className={cn(
          "fixed right-3 z-[45] touch-none select-none",
          dragging ? "cursor-grabbing" : "cursor-grab",
        )}
        {...handlers}
        onPointerUp={(e) => {
          handlers.onPointerUp(e);
          if (!movedRef.current) setCollapsed(false);
        }}
        role="button"
        tabIndex={0}
        aria-label="Open call dock"
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") setCollapsed(false);
        }}
      >
        <div className="flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-background/90 py-1.5 pl-2 pr-2.5 shadow-lg shadow-black/30 backdrop-blur">
          <ChevronLeft className="size-4 text-emerald-400" aria-hidden />
          <Video className="size-4 text-emerald-400" aria-hidden />
          <span className="text-xs font-semibold tabular-nums text-foreground">
            {voice.participants.length}
          </span>
        </div>
      </div>
    );
  }

  // --- Expanded dock --------------------------------------------------------
  return (
    <div
      ref={ref}
      style={{ top: y ?? 96 }}
      className="fixed right-3 z-[45] flex flex-col gap-2 rounded-2xl border border-border/60 bg-background/90 p-2 shadow-xl shadow-black/40 backdrop-blur-md"
    >
      {/* Header: drag handle + view switcher + collapse */}
      <div className="flex items-center gap-1">
        <span
          {...handlers}
          className={cn(
            "flex items-center gap-1 rounded-md py-1 pl-0.5 pr-1 text-muted-foreground touch-none select-none",
            dragging ? "cursor-grabbing" : "cursor-grab",
          )}
          aria-label="Drag to reposition"
        >
          <GripVertical className="size-4" aria-hidden />
          <span className="size-1.5 rounded-full bg-emerald-400 shadow-[0_0_6px_var(--glow)]" aria-hidden />
        </span>

        {origin && (
          <button
            type="button"
            onClick={() => router.push(origin.href)}
            aria-label={origin.label}
            title={origin.label}
            className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <CornerUpLeft className="size-4" />
          </button>
        )}

        <div className="mx-auto flex items-center gap-0.5 rounded-lg bg-muted/40 p-0.5">
          {(Object.keys(VIEWS) as ViewMode[]).map((mode) => {
            const Icon = VIEWS[mode].icon;
            const active = view === mode;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => setView(mode)}
                aria-pressed={active}
                aria-label={VIEWS[mode].label}
                title={VIEWS[mode].label}
                className={cn(
                  "flex size-7 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "bg-primary/20 text-primary"
                    : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                )}
              >
                <Icon className="size-4" />
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setCollapsed(true)}
          aria-label="Collapse call dock"
          title="Collapse"
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Minimize2 className="size-4" />
        </button>
      </div>

      {/* Tiles */}
      {shown.length > 0 ? (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: `repeat(${cfg.cols}, ${cfg.w}px)`,
            gap: GAP,
          }}
        >
          {shown.map((p) => (
            <OverlayTile key={p.id} p={p} w={cfg.w} h={cfg.h} />
          ))}
        </div>
      ) : (
        <div className="flex h-20 w-[200px] items-center justify-center rounded-lg bg-muted/30 text-xs text-muted-foreground">
          Waiting for the crew…
        </div>
      )}

      {/* Controls */}
      <div className="flex items-center justify-center gap-1.5">
        <OverlayCtrl label={voice.muted ? "Unmute" : "Mute"} active={voice.muted} onClick={() => void voice.toggleMute()}>
          {voice.muted ? <MicOff className="size-4" /> : <Mic className="size-4" />}
        </OverlayCtrl>
        <OverlayCtrl
          label={voice.cameraOn ? "Stop camera" : "Start camera"}
          active={voice.cameraOn}
          accent
          onClick={() => void voice.toggleCamera()}
        >
          {voice.cameraOn ? <Video className="size-4" /> : <VideoOff className="size-4" />}
        </OverlayCtrl>
        <OverlayCtrl
          label={voice.screenSharing ? "Stop sharing" : "Share screen"}
          active={voice.screenSharing}
          accent
          onClick={() => void voice.toggleScreenShare()}
        >
          {voice.screenSharing ? <ScreenShareOff className="size-4" /> : <ScreenShare className="size-4" />}
        </OverlayCtrl>
        <button
          type="button"
          onClick={() => void voice.leave()}
          aria-label="Leave call"
          title="Leave call"
          className="flex size-8 items-center justify-center rounded-lg bg-destructive/90 text-white transition-colors hover:bg-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <PhoneOff className="size-4" />
        </button>
      </div>
    </div>
  );
}

function OverlayCtrl({
  label,
  active,
  accent,
  onClick,
  children,
}: {
  label: string;
  active: boolean;
  accent?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={label}
      title={label}
      className={cn(
        "flex size-8 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? accent
            ? "bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30"
            : "bg-destructive/15 text-destructive hover:bg-destructive/25"
          : "bg-muted/40 text-muted-foreground hover:bg-muted/70 hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

export default CallOverlay;
