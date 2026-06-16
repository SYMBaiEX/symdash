"use client";

import * as React from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { MessageLite } from "./types";
import type { MessageActionHandlers } from "./MessageInteractions";

export type RoomReplyTarget = {
  id: Id<"roomMessages">;
  authorName: string;
  preview: string;
};

/** A short reply-banner-friendly preview of a channel message. */
function quickPreview(m: MessageLite): string {
  if (m.deleted) return "deleted message";
  if (m.content.trim()) return m.content.trim();
  const n = m.attachments?.length ?? 0;
  if (n) return n === 1 ? "Attachment" : `${n} attachments`;
  return "";
}

/**
 * Shared message-interaction wiring for the channel + agent-DM panes (both render
 * <RoomMessage> over `api.rooms.*`). Binds react/edit/delete/pin mutations and
 * owns the reply + in-place-edit state. `makeActions(m)` returns the per-message
 * handlers a <RoomMessage> needs. Editing is always own-only; deletion is
 * available for the viewer's own messages and — when `canManageMessages` is
 * true (the `manage_messages` permission) — for anyone else's too.
 */
export function useRoomChat(
  canManageMessages = false,
  onCreateThread?: (parentMessageId: Id<"roomMessages">) => void,
  onForward?: (messageId: Id<"roomMessages">) => void,
) {
  const react = useMutation(api.rooms.reactToRoomMessage);
  const editMessage = useMutation(api.rooms.editRoomMessage);
  const deleteMessage = useMutation(api.rooms.deleteRoomMessage);
  const setPinned = useMutation(api.rooms.setRoomMessagePinned);
  const reportMessage = useMutation(api.reports.reportMessage);

  const [reply, setReply] = React.useState<RoomReplyTarget | null>(null);
  const [editing, setEditing] = React.useState<{
    id: Id<"roomMessages">;
    value: string;
  } | null>(null);

  const makeActions = React.useCallback(
    (m: MessageLite): MessageActionHandlers => {
      const isOwn = m.authorType === "user" && m.isViewer;
      // Own message → always deletable; otherwise the manage_messages permission
      // lets a moderator remove it (the backend re-checks). Editing stays own-only.
      const canDelete = !m.deleted && (isOwn || canManageMessages);
      const doDelete = () => {
        const tid = setTimeout(() => {
          void deleteMessage({ messageId: m.id }).catch(() =>
            toast.error("Couldn't delete."),
          );
        }, 5000);
        toast("Message deleted", {
          action: { label: "Undo", onClick: () => clearTimeout(tid) },
        });
      };
      return {
        onReact: (emoji) =>
          void react({ messageId: m.id, emoji }).catch(() =>
            toast.error("Couldn't react."),
          ),
        onReply: () => {
          setReply({
            id: m.id,
            authorName: m.isViewer ? "yourself" : m.authorName,
            preview: quickPreview(m),
          });
          setEditing(null);
        },
        onCopy: () =>
          void navigator.clipboard
            .writeText(m.content)
            .then(() => toast.success("Copied to clipboard"))
            .catch(() => toast.error("Couldn't copy.")),
        onPin: () =>
          void setPinned({ messageId: m.id, pinned: !m.pinned })
            .then(() => toast.success(m.pinned ? "Unpinned" : "Pinned"))
            .catch(() => toast.error("Couldn't update pin.")),
        ...(onCreateThread && !m.deleted && m.kind === "text"
          ? { onCreateThread: () => onCreateThread(m.id) }
          : {}),
        ...(onForward && !m.deleted
          ? { onForward: () => onForward(m.id) }
          : {}),
        // You can report anyone else's message (not your own).
        ...(!isOwn && !m.deleted
          ? {
              onReport: () => {
                const reason =
                  typeof window !== "undefined"
                    ? window.prompt("Report this message — why?") ?? ""
                    : "";
                if (!reason.trim()) return;
                void reportMessage({ messageId: m.id, reason })
                  .then(() => toast.success("Reported — moderators will review."))
                  .catch(() => toast.error("Couldn't submit the report."));
              },
            }
          : {}),
        ...(isOwn
          ? {
              onEdit: () => {
                setEditing({ id: m.id, value: m.content });
                setReply(null);
              },
            }
          : {}),
        ...(canDelete ? { onDelete: doDelete } : {}),
      };
    },
    [react, setPinned, deleteMessage, reportMessage, canManageMessages, onCreateThread, onForward],
  );

  const saveEdit = React.useCallback(async () => {
    if (!editing) return;
    try {
      await editMessage({ messageId: editing.id, content: editing.value.trim() });
      setEditing(null);
    } catch {
      toast.error("Couldn't save your edit.");
    }
  }, [editing, editMessage]);

  return { reply, setReply, editing, setEditing, makeActions, saveEdit };
}
