"use client";

import * as React from "react";
import { useMutation, useQuery } from "convex/react";
import { Loader2, MessageSquareWarning } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { AgentDmTranscript } from "@/components/dm/AgentDmTranscript";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-media-query";
import { useUIStore } from "@/lib/store";

/**
 * Global agent-chat launcher.
 *
 * Agent profile panels can open this sheet from anywhere in the app. The sheet
 * deliberately resolves the same company-scoped DM room used by `/dms` instead
 * of maintaining a second `chatMessages` transcript. That gives every entry
 * point streaming AI SDK parts, attachments, sources, tools, threads, stop, and
 * regenerate behavior from the shared room chat surface.
 */
export function AgentChat() {
  const { chatAgentId, closeChat } = useUIStore();
  const isMobile = useIsMobile();
  const agentId = chatAgentId as Id<"agents"> | null;

  return (
    <Sheet open={agentId !== null} onOpenChange={(open) => !open && closeChat()}>
      <SheetContent
        side={isMobile ? "bottom" : "right"}
        showCloseButton={false}
        aria-label="Agent direct message"
        className={
          isMobile
            ? "h-[92dvh] max-h-[92dvh] w-full max-w-full gap-0 overflow-hidden rounded-t-3xl p-0"
            : "h-full w-[min(46rem,92vw)] max-w-[min(46rem,92vw)] gap-0 overflow-hidden p-0 sm:max-w-[min(46rem,92vw)]"
        }
      >
        {agentId ? (
          <AgentChatRoom key={String(agentId)} agentId={agentId} onClose={closeChat} />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function AgentChatRoom({
  agentId,
  onClose,
}: {
  agentId: Id<"agents">;
  onClose: () => void;
}) {
  const agent = useQuery(api.agents.get, { agentId });
  const companyId = agent?.companyId;
  const company = useQuery(
    api.companies.get,
    companyId ? { companyId } : "skip",
  );
  const ensureDmRoom = useMutation(api.rooms.ensureDmRoom);
  const [roomId, setRoomId] = React.useState<Id<"chatRooms"> | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!companyId) return;
    let active = true;
    void ensureDmRoom({ companyId, agentId })
      .then((result) => {
        if (active) setRoomId(result.roomId);
      })
      .catch(() => {
        if (active) setError("This direct message could not be opened.");
      });
    return () => {
      active = false;
    };
  }, [agentId, companyId, ensureDmRoom]);

  if (agent === undefined) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2 className="size-4 animate-spin" aria-hidden />
          Opening conversation…
        </div>
      </div>
    );
  }

  if (!agent || error) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-8 text-center">
        <span className="flex size-12 items-center justify-center rounded-2xl bg-destructive/10 text-destructive ring-1 ring-destructive/20">
          <MessageSquareWarning className="size-5" aria-hidden />
        </span>
        <div className="space-y-1">
          <p className="text-sm font-semibold text-foreground">Conversation unavailable</p>
          <p className="text-xs text-muted-foreground">
            {error ?? "This agent is no longer available in a server you can access."}
          </p>
        </div>
        <Button type="button" variant="outline" onClick={onClose}>
          Close
        </Button>
      </div>
    );
  }

  if (!roomId || company === undefined) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2 className="size-4 animate-spin" aria-hidden />
          Opening conversation…
        </div>
      </div>
    );
  }

  return (
    <AgentDmTranscript
      roomId={roomId}
      companyId={agent.companyId}
      agentId={agentId}
      agentName={agent.name}
      agentRole={agent.role}
      agentIsCeo={agent.isCeo}
      agentState={agent.currentState}
      avatarUrl={agent.avatarUrl ?? null}
      accentColor={agent.accentColor ?? null}
      companyName={company?.name ?? null}
      onBack={onClose}
      showBackOnDesktop
      backLabel="Close conversation"
    />
  );
}
