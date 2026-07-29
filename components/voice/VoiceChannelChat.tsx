"use client";

import * as React from "react";
import { useQuery, useMutation, usePaginatedQuery } from "convex/react";
import { MessageSquare } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { RoomMessage } from "@/components/chat/RoomMessage";
import { ChatComposer } from "@/components/chat/ChatComposer";
import { useRoomChat } from "@/components/chat/useRoomChat";
import {
  dayLabel,
  isGroupedWith,
  DayDivider,
} from "@/components/chat/transcript";
import type { AgentMentionLite, MessageLite } from "@/components/chat/types";
import { useStickyScroll } from "@/hooks/use-sticky-scroll";
import { cn } from "@/lib/utils";

interface CrewView {
  id: Id<"agents">;
  name: string;
  roleKey: string;
  isCeo: boolean;
}

/**
 * VoiceChannelChat — the text chat for a voice channel (a `chatRooms
 * kind:"voice"` room), shown beside the call view AND openable from the
 * sidebar without joining the call. Full transcript parity with the channel
 * pane: message actions (react/reply/edit/delete/pin), attachments via the
 * composer, day dividers, author grouping, timestamps, and media-load-safe
 * sticky scrolling. @mention an agent to bring it in / task it in writing.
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
  const messagePage = usePaginatedQuery(
    api.rooms.listMessages,
    { roomId },
    { initialNumItems: 120 },
  );
  const messages = React.useMemo(
    () =>
      messagePage.status === "LoadingFirstPage"
        ? undefined
        : (messagePage.results.slice().reverse() as MessageLite[]),
    [messagePage.results, messagePage.status],
  );
  const crew = useQuery(api.world.agentViews, { companyId }) as
    | CrewView[]
    | undefined;
  const markRead = useMutation(api.rooms.markRead);
  const chat = useRoomChat();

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

  const count = messages?.length ?? 0;
  const lastId = count ? messages![count - 1].id : null;
  const { setScrollRef, setContentRef } = useStickyScroll(count, roomId);

  React.useEffect(() => {
    void markRead({ roomId });
  }, [roomId, lastId, markRead]);

  const loading = messages === undefined;

  return (
    <div className={cn("flex min-h-0 flex-1 flex-col", className)}>
      <div ref={setScrollRef} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-3 py-3">
        <div ref={setContentRef} className="flex min-h-full flex-col">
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
          <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
            <MessageSquare className="size-6 text-muted-foreground/50" aria-hidden />
            <p className="text-sm font-medium text-foreground">No messages yet</p>
            <p className="max-w-[14rem] text-xs text-muted-foreground">
              Chat here during the call — @mention an agent to give it a task.
            </p>
          </div>
        ) : (
          messages!.map((m, i) => {
            const prev = messages![i - 1];
            const crossesDay =
              !prev || dayLabel(prev.createdAt) !== dayLabel(m.createdAt);
            const grouped = isGroupedWith(prev, m, crossesDay);
            return (
              <React.Fragment key={m.id}>
                {crossesDay && <DayDivider ts={m.createdAt} />}
                <RoomMessage
                  message={m}
                  grouped={grouped}
                  className={grouped ? "mt-0.5" : "mt-3"}
                  actions={chat.makeActions(m)}
                  editing={
                    chat.editing?.id === m.id
                      ? {
                          value: chat.editing.value,
                          onChange: (v) => chat.setEditing({ id: m.id, value: v }),
                          onSave: () => void chat.saveEdit(),
                          onCancel: () => chat.setEditing(null),
                        }
                      : undefined
                  }
                />
              </React.Fragment>
            );
          })
        )}
        </div>
      </div>
      <div className="shrink-0 border-t border-border/60 p-2">
        <ChatComposer
          roomId={roomId}
          agents={mentionAgents}
          placeholder="Message this channel…  @mention an agent"
          replyTo={chat.reply}
          onClearReply={() => chat.setReply(null)}
        />
      </div>
    </div>
  );
}

export default VoiceChannelChat;
