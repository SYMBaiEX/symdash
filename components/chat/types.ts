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
 * An ordered piece of a rich agent turn. The contract mirrors AI SDK 7's
 * UIMessage parts while remaining serializable in Convex:
 * - text / reasoning stream incrementally
 * - tools move through input → approval/output/error states
 * - model and tool sources render as first-class citations
 * - generated files can be surfaced without being folded into prose
 *
 * Older persisted `{ type: "tool" }` rows remain valid, so this is an additive
 * migration rather than a destructive message rewrite.
 */
export type MessagePart =
  | {
      type: "text";
      id?: string;
      text: string;
      state?: "streaming" | "done";
    }
  | {
      type: "reasoning";
      id?: string;
      text: string;
      state?: "streaming" | "done";
    }
  | {
      type: "source-url";
      sourceId: string;
      url: string;
      title?: string;
    }
  | {
      type: "source-document";
      sourceId: string;
      mediaType: string;
      title: string;
      filename?: string;
    }
  | {
      type: "file";
      url: string;
      mediaType: string;
      filename?: string;
    }
  | {
      type: "tool";
      toolCallId?: string;
      approvalId?: string;
      toolName: string;
      title?: string;
      state:
        | "input-streaming"
        | "input-available"
        | "approval-requested"
        | "output-available"
        | "output-error"
        | "output-denied";
      input?: unknown;
      output?: unknown;
      errorText?: string;
      taskId?: string | null;
    };

/** Operational metadata for one AI SDK 7 agent run. No prompt or response
 * content is stored here; it is safe to expose in the message details UI. */
export interface MessageRun {
  status: "submitted" | "streaming" | "completed" | "failed" | "aborted";
  provider?: string;
  modelId?: string;
  finishReason?: string;
  stepCount?: number;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  reasoningTokens?: number;
  cacheReadTokens?: number;
  startedAt?: number;
  completedAt?: number;
  errorCode?: string;
  recoveredFromStreamInterruption?: boolean;
}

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
  /** AI SDK 7 run state/usage for rich assistant turns. */
  run?: MessageRun | null;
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
