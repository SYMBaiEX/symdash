"use client";

import * as React from "react";
import { useQuery, useMutation } from "convex/react";
import { MessageSquare } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { RoomMessage } from "@/components/chat/RoomMessage";
import { ChatComposer } from "@/components/chat/ChatComposer";
import type { AgentMentionLite, MessageLite } from "@/components/chat/types";
import { cn } from "@/lib/utils";

interface CrewView {
  id: Id<"agents">;
  name: string;
  roleKey: string;
  isCeo: boolean;
}

/**
 * VoiceChannelChat — the text chat for a voice channel (a `chatRooms kind:"voice"`
 * room), shown in a side panel of the call view. Reuses the room message model so
 * agent + human responses during a call are visible (and persist) here. Lets you
 * @mention an agent to bring it in / give it a task in writing too.
 */
export function VoiceChannelChat({
  roomId,
  companyId,
  className,
}: {
  roomId: Id<"chatRooms">;
  companyId: Id<"companies">;
  className?: string;
}) {
  const messages = useQuery(api.rooms.listMessages, { roomId, limit: 120 }) as
    | MessageLite[]
    | undefined;
  const crew = useQuery(api.world.agentViews, { companyId }) as
    | CrewView[]
    | undefined;
  const markRead = useMutation(api.rooms.markRead);

  const mentionAgents: AgentMentionLite[] = React.useMemo(
    () =>
      (crew ?? []).map((a) => ({
        id: a.id,
        name: a.name,
        roleKey: a.roleKey,
        isCeo: a.isCeo,
      })),
    [crew],
  );

  const scrollRef = React.useRef<HTMLDivElement | null>(null);
  const count = messages?.length ?? 0;
  const lastId = count ? messages![count - 1].id : null;

  React.useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [count]);

  React.useEffect(() => {
    void markRead({ roomId });
  }, [roomId, lastId, markRead]);

  const loading = messages === undefined;

  return (
    <div className={cn("flex min-h-0 flex-1 flex-col", className)}>
      <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
        {loading ? (
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex gap-2.5">
                <div className="size-7 shrink-0 animate-pulse rounded-full bg-muted/50" />
                <div className="h-10 w-2/3 animate-pulse rounded-2xl bg-muted/40" />
              </div>
            ))}
          </div>
        ) : count === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
            <MessageSquare className="size-6 text-muted-foreground/50" aria-hidden />
            <p className="text-sm font-medium text-foreground">No messages yet</p>
            <p className="max-w-[14rem] text-xs text-muted-foreground">
              Chat here during the call — @mention an agent to give it a task.
            </p>
          </div>
        ) : (
          messages!.map((m) => <RoomMessage key={m.id} message={m} />)
        )}
      </div>
      <div className="shrink-0 border-t border-border/60 p-2">
        <ChatComposer
          roomId={roomId}
          agents={mentionAgents}
          placeholder="Message this channel…  @mention an agent"
        />
      </div>
    </div>
  );
}

export default VoiceChannelChat;
