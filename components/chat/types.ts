import type { Id } from "@/convex/_generated/dataModel";
import type {
  ChatAttachment,
  ChatReaction,
  ChatReplyPreview,
} from "./MessageInteractions";

/** A room as returned by `api.rooms.listRooms`. */
export interface RoomLite {
  id: Id<"chatRooms">;
  folderId: Id<"chatFolders"> | null;
  kind: "general" | "task" | "dm" | "topic";
  name: string;
  topic: string | null;
  taskId: Id<"tasks"> | null;
  primaryAgentId: Id<"agents"> | null;
  order: number;
  lastMessageAt: number;
  lastMessagePreview: string | null;
  messageCount: number;
  unread: boolean;
}

/** A folder as returned by `api.rooms.listFolders`. */
export interface FolderLite {
  _id: Id<"chatFolders">;
  name: string;
  order: number;
  icon?: string;
}

/**
 * An ordered piece of a rich agent turn (AI-Elements shaped). Tool parts carry
 * the call input + result; the agent's prose is a text part. Persisted on
 * `roomMessages.meta.parts` and streamed in live as the tool loop runs.
 */
export type MessagePart =
  | { type: "text"; text: string }
  | { type: "reasoning"; text: string }
  | {
      type: "tool";
      toolName: string;
      state: "input-available" | "output-available" | "output-error";
      input?: unknown;
      output?: unknown;
      errorText?: string;
      taskId?: string | null;
    };

/** A message as returned by `api.rooms.listMessages`. */
export interface LinkEmbed {
  url: string;
  title: string | null;
  description: string | null;
  image: string | null;
  siteName: string | null;
}

export interface MessageLite {
  id: Id<"roomMessages">;
  authorType: "user" | "agent" | "system";
  authorAgentId: Id<"agents"> | null;
  /** The human author's id (null for agents/system). */
  authorUserId: Id<"users"> | null;
  /** True only for the requesting viewer's own messages — drives right-alignment. */
  isViewer: boolean;
  authorName: string;
  authorRole: string | null;
  authorIsCeo: boolean;
  /** Avatar for human teammates (null for agents/system + the viewer). */
  authorAvatarUrl: string | null;
  /** Highest-priority role color for a human author (null = none). */
  authorColor?: string | null;
  content: string;
  kind: "text" | "event" | "artifact" | "handoff";
  pending: boolean;
  taskId: Id<"tasks"> | null;
  /** Rich agent-turn parts (tool calls + reasoning + text); null for plain msgs. */
  parts?: MessagePart[] | null;
  /** Message-interaction layer (reactions/media/reply/edit/pin). Optional so
      callers that don't hydrate them still typecheck. */
  attachments?: ChatAttachment[];
  reactions?: ChatReaction[];
  /** Open-Graph link previews resolved server-side after send. */
  embeds?: LinkEmbed[];
  /** Set when this message was forwarded from another channel. */
  forwardedFrom?: { roomName: string } | null;
  /** Inline GIF URL (Tenor), rendered as an image. */
  gif?: string | null;
  replyTo?: ChatReplyPreview | null;
  editedAt?: number | null;
  deleted?: boolean;
  pinned?: boolean;
  /** Set when a side-thread branches off this message (drives the reply chip). */
  thread?: {
    id: Id<"roomThreads">;
    name: string;
    messageCount: number;
    lastMessageAt: number | null;
  } | null;
  createdAt: number;
}

/** A crew member for @mention autocomplete (from `api.world.agentViews`). */
export interface AgentMentionLite {
  id: Id<"agents">;
  name: string;
  roleKey: string;
  isCeo: boolean;
}

/**
 * Deterministic accent hue for an agent, derived from its id so the same agent
 * always glows the same color across the map + chat. Returns an oklch string.
 */
export function agentHue(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 360;
  // Bias toward the cool ice-blue / cyan / violet end to match Starlight.
  const hue = 190 + (h % 110); // 190–300
  return `oklch(0.72 0.13 ${hue})`;
}

/**
 * Deterministic accent hue for a human teammate, derived from their user id.
 * Biased to the magenta/rose arc so teammates read as visually distinct from
 * the cool-hued agents without entering warm amber territory.
 */
export function userHue(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 360;
  const hue = 330 + (h % 60); // 330–390 (wraps): magenta / rose
  return `oklch(0.74 0.12 ${hue})`;
}
