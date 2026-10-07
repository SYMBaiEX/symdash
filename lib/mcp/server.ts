import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ErrorCode,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  McpError,
  ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import {
  OpenAIUiToolMetadataSchema,
  type OpenAIUiToolMetadata,
} from "@openai/mcp-extensions/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { z } from "zod";
import { MCP_APP_SCOPE, MCP_READ_SCOPE, MCP_WRITE_SCOPE } from "./scopes";
import { getMcpIssuer } from "./oauth";
import { convexClientAs } from "./convex";
import { sidebarAppHtml } from "./sidebar-app";

export type McpIdentity = {
  userId: Id<"users">;
  scopes: string[];
} | null;

type McpTool = {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  icons?: Array<Record<string, unknown>>;
  annotations: Record<string, unknown>;
  securitySchemes: Array<Record<string, unknown>>;
  _meta?: Record<string, unknown>;
};

const emptySchema = { type: "object", properties: {}, additionalProperties: false };
// Keep the MCP App resource identity stable across compatible JS bundle
// updates. The immutable asset path carries the bundle revision; bump this
// resource version only when the HTML/bridge contract becomes incompatible.
const SIDEBAR_RESOURCE_URI = "ui://symdash/workspace-v4";
const LEGACY_SIDEBAR_RESOURCE_URIS = new Set([
  "ui://symdash/workspace-v2",
  "ui://symdash/workspace-v3",
]);
const MCP_APP_HTML_MIME_TYPE = "text/html;profile=mcp-app";
const isSidebarResourceUri = (uri: string) =>
  uri === SIDEBAR_RESOURCE_URI ||
  LEGACY_SIDEBAR_RESOURCE_URIS.has(uri) ||
  /^ui:\/\/symdash\/workspace-[a-f0-9]{12}$/.test(uri);
const serverIdSchema = z.string().min(8).max(128);
const channelIdSchema = z.string().min(8).max(128);
const optionalOAuth = (scope: string) => [
  { type: "noauth" },
  { type: "oauth2", scopes: [scope] },
];

function text(data: unknown) {
  const json = JSON.stringify(data);
  const structuredContent = Array.isArray(data)
    ? { items: data }
    : data && typeof data === "object"
      ? data as Record<string, unknown>
      : { value: data };
  return {
    content: [{ type: "text" as const, text: json }],
    structuredContent,
  };
}

function symdashIcon() {
  return {
    src: `${getMcpIssuer()}/symdash-app.svg`,
    mimeType: "image/svg+xml",
    sizes: ["any"],
  };
}


function error(message: string, scope: string, reason = "invalid_token") {
  const metadata = `${getMcpIssuer()}/.well-known/oauth-protected-resource`;
  return {
    content: [{ type: "text" as const, text: message }],
    isError: true,
    _meta: {
      "mcp/www_authenticate": [
        `Bearer resource_metadata="${metadata}", error="${reason}", error_description="${message}", scope="${scope}"`,
      ],
    },
  };
}

function buildTools(): McpTool[] {
  const openAiUiMetadata = OpenAIUiToolMetadataSchema.parse({
    entrypoints: [{ type: "global" }, { type: "thread" }],
  }) satisfies OpenAIUiToolMetadata;
  return [
  {
    name: "open_symdash",
    title: "Open SYMDash",
    description: "Open the live SYMDash website in ChatGPT, with the full workspace and website navigation.",
    inputSchema: emptySchema,
    outputSchema: { type: "object", properties: { opened: { type: "boolean" } }, required: ["opened"], additionalProperties: false },
    icons: [symdashIcon()],
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    securitySchemes: [{ type: "noauth" }],
    _meta: {
      ui: { resourceUri: SIDEBAR_RESOURCE_URI },
      "openai/outputTemplate": SIDEBAR_RESOURCE_URI,
      "openai/ui": openAiUiMetadata,
    },
  },
  {
    name: "create_embed_session",
    title: "Start the SYMDash website session",
    description: "Create a one-use, short-lived handoff so the full first-party website can run inside the ChatGPT app.",
    inputSchema: emptySchema,
    outputSchema: { type: "object", properties: { created: { type: "boolean" } }, required: ["created"], additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    securitySchemes: optionalOAuth(MCP_APP_SCOPE),
    _meta: { ui: { visibility: ["app"] } },
  },
  {
    name: "get_profile",
    title: "Get my SYMDash profile",
    description: "Return your stable SYMDash profile id, display name, and searchable handle.",
    inputSchema: emptySchema,
    outputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        displayName: { type: "string" },
        handle: { type: ["string", "null"] },
        avatarUrl: { type: ["string", "null"] },
      },
      required: ["id", "displayName", "handle", "avatarUrl"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    securitySchemes: optionalOAuth(MCP_READ_SCOPE),
    _meta: { "openai/profile": true },
  },
  {
    name: "search_members",
    title: "Find SYMDash members",
    description: "Find SYMDash members by their public handle or display name. Results include handles to disambiguate duplicate names; email addresses are not searched or returned.",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string", minLength: 2, maxLength: 120, description: "A public SYMDash handle or display name" } },
      required: ["query"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: { items: { type: "array", items: { type: "object", properties: { handle: { type: "string" }, displayName: { type: "string" } }, required: ["handle", "displayName"], additionalProperties: false } } },
      required: ["items"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    securitySchemes: optionalOAuth(MCP_READ_SCOPE),
  },
  {
    name: "list_servers",
    title: "List my SYMDash servers",
    description: "List servers available to your signed-in SYMDash account.",
    inputSchema: emptySchema,
    outputSchema: {
      type: "object",
      properties: { items: { type: "array", items: { type: "object", properties: { id: { type: "string" }, name: { type: "string" }, status: { type: "string" } }, required: ["id", "name", "status"], additionalProperties: false } } },
      required: ["items"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    securitySchemes: optionalOAuth(MCP_READ_SCOPE),
  },
  {
    name: "list_channels",
    title: "List server channels",
    description: "List open channels in a SYMDash server that your account can see.",
    inputSchema: {
      type: "object",
      properties: { serverId: { type: "string", description: "SYMDash server id" } },
      required: ["serverId"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: { items: { type: "array", items: { type: "object", properties: { id: { type: "string" }, name: { type: "string" }, topic: { type: ["string", "null"] }, kind: { type: "string" } }, required: ["id", "name", "topic", "kind"], additionalProperties: false } } },
      required: ["items"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    securitySchemes: optionalOAuth(MCP_READ_SCOPE),
  },
  {
    name: "read_channel",
    title: "Read a SYMDash channel",
    description: "Read the latest messages in a channel visible to your SYMDash account.",
    inputSchema: {
      type: "object",
      properties: {
        channelId: { type: "string", description: "SYMDash channel id" },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 20 },
      },
      required: ["channelId"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: { items: { type: "array", items: { type: "object", properties: { id: { type: "string" }, author: { type: "string" }, content: { type: "string" }, createdAt: { type: "number" } }, required: ["id", "author", "content", "createdAt"], additionalProperties: false } } },
      required: ["items"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    securitySchemes: optionalOAuth(MCP_READ_SCOPE),
  },
  {
    name: "search_messages",
    title: "Search SYMDash messages",
    description: "Search messages in a server, limited to channels your account can access.",
    inputSchema: {
      type: "object",
      properties: {
        serverId: { type: "string", description: "SYMDash server id" },
        query: { type: "string", minLength: 2, maxLength: 120 },
        channelId: { type: "string", description: "Optional channel id" },
        limit: { type: "integer", minimum: 1, maximum: 30, default: 15 },
      },
      required: ["serverId", "query"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: { items: { type: "array", items: { type: "object", properties: { id: { type: "string" }, channelId: { type: "string" }, channelName: { type: "string" }, authorName: { type: "string" }, content: { type: "string" }, createdAt: { type: "number" } }, required: ["id", "channelId", "channelName", "authorName", "content", "createdAt"], additionalProperties: false } } },
      required: ["items"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    securitySchemes: optionalOAuth(MCP_READ_SCOPE),
  },
  {
    name: "post_message",
    title: "Post a SYMDash message",
    description: "Post a message as your SYMDash account. Ask the user to review and confirm the exact channel and text before calling this tool.",
    inputSchema: {
      type: "object",
      properties: {
        channelId: { type: "string", description: "SYMDash channel id" },
        content: { type: "string", minLength: 1, maxLength: 4000 },
      },
      required: ["channelId", "content"],
      additionalProperties: false,
    },
    outputSchema: { type: "object", properties: { sent: { type: "boolean" }, messageId: { type: ["string", "null"] } }, required: ["sent", "messageId"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    securitySchemes: optionalOAuth(MCP_WRITE_SCOPE),
  },
  ];
}

function parseArguments<T>(schema: z.ZodType<T>, args: Record<string, unknown> | undefined): T {
  return schema.parse(args ?? {});
}

function hasScope(identity: McpIdentity, scope: string): identity is NonNullable<McpIdentity> {
  return Boolean(identity?.scopes.includes(scope));
}

export function createMcpServer(identity: McpIdentity) {
  const tools = buildTools();
  const server = new Server(
    {
      name: "symdash-community",
      title: "SYMDash Community",
      version: "1.0.2",
      websiteUrl: getMcpIssuer(),
      icons: [symdashIcon()],
    },
    {
      capabilities: { tools: { listChanged: false }, resources: { listChanged: false } },
      instructions: "Use SYMDash only within the signed-in user's membership and channel permissions. Ask for user confirmation before post_message.",
    },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: tools.map((tool) => ({
      ...tool,
      _meta: {
        ...tool._meta,
        // ChatGPT reads this compatibility mirror for tool authorization.
        securitySchemes: tool.securitySchemes,
      },
    })),
  } as never));
  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: [{
      uri: SIDEBAR_RESOURCE_URI,
      name: "SYMDash Website",
      description: "The live SYMDash website, embedded with the signed-in member's workspace.",
      mimeType: MCP_APP_HTML_MIME_TYPE,
    }],
  }));
  server.setRequestHandler(ReadResourceRequestSchema, async ({ params }) => {
    if (!isSidebarResourceUri(params.uri)) {
      throw new McpError(ErrorCode.InvalidParams, "Unknown SYMDash app resource");
    }
    return {
      contents: [{
        uri: params.uri,
        mimeType: MCP_APP_HTML_MIME_TYPE,
        text: sidebarAppHtml(getMcpIssuer()),
        _meta: {
          ui: {
            csp: {
              connectDomains: [],
              frameDomains: [getMcpIssuer()],
              resourceDomains: [getMcpIssuer()],
            },
          },
          "openai/ui": {
            preferredDisplayMode: "fullscreen",
            availableDisplayModes: ["fullscreen"],
          },
        },
      }],
    };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    if (name === "open_symdash") {
      return {
        content: [{ type: "text", text: "The live SYMDash website is opening inside ChatGPT." }],
        structuredContent: { opened: true },
      };
    }

    const requiredScope =
      name === "create_embed_session"
        ? MCP_APP_SCOPE
        : name === "post_message"
          ? MCP_WRITE_SCOPE
          : MCP_READ_SCOPE;
    if (!hasScope(identity, requiredScope)) {
      const message = identity
        ? `This action requires ${requiredScope}. Reconnect SYMDash in your OpenAI app and approve that permission.`
        : "Connect your SYMDash account to your OpenAI app to use this tool.";
      return error(message, requiredScope, identity ? "insufficient_scope" : "invalid_token");
    }

    try {
      if (name === "create_embed_session") {
        parseArguments(z.object({}).strict(), args);
        const client = await convexClientAs(identity.userId);
        const code = await client.mutation(api.mcpOAuth.createEmbedCode, {});
        return {
          content: [{ type: "text", text: "SYMDash website session is ready." }],
          structuredContent: { created: true },
          // The one-use credential is delivered to the app only and must never
          // be included in content or structured output shown to the model.
          _meta: { embedCode: code },
        };
      }

      const client = await convexClientAs(identity.userId);
      switch (name) {
        case "get_profile": {
          parseArguments(z.object({}).strict(), args);
          const viewer = await client.query(api.users.viewer, {});
          if (!viewer?.profile?.mcpProfileId) throw new Error("SYMDash profile is unavailable");
          return text({
            id: viewer.profile.mcpProfileId,
            displayName: viewer.profile.displayName ?? viewer.user?.name ?? "SYMDash member",
            handle: viewer.profile.username ?? null,
            avatarUrl: viewer.profile.avatarUrl ?? null,
          });
        }
        case "list_servers": {
          parseArguments(z.object({}).strict(), args);
          const servers = await client.query(api.companies.listAccessible, {});
          return text(servers.map((server) => ({ id: server._id, name: server.name, status: server.status })));
        }
        case "search_members": {
          const input = parseArguments(z.object({
            query: z.string().trim().min(2).max(120),
          }).strict(), args);
          const members = await client.query(api.mcpOAuth.searchMembers, { query: input.query });
          return text(members.map(({ handle, displayName }) => ({ handle, displayName })));
        }
        case "list_channels": {
          const input = parseArguments(z.object({ serverId: serverIdSchema }).strict(), args);
          const channels = await client.query(api.rooms.listRooms, { companyId: input.serverId as Id<"companies"> });
          return text(channels.map((channel) => ({ id: channel.id, name: channel.name, topic: channel.topic, kind: channel.kind })));
        }
        case "read_channel": {
          const input = parseArguments(z.object({
            channelId: channelIdSchema,
            limit: z.number().int().min(1).max(50).optional().default(20),
          }).strict(), args);
          const result = await client.query(api.rooms.listMessages, {
            roomId: input.channelId as Id<"chatRooms">,
            paginationOpts: { numItems: input.limit, cursor: null },
          });
          return text(result.page.filter((message) => !message.deleted).map((message) => ({
            id: message.id,
            author: message.authorName,
            content: message.content,
            createdAt: message.createdAt,
          })));
        }
        case "search_messages": {
          const input = parseArguments(z.object({
            serverId: serverIdSchema,
            query: z.string().trim().min(2).max(120),
            channelId: channelIdSchema.optional(),
            limit: z.number().int().min(1).max(30).optional().default(15),
          }).strict(), args);
          const matches = await client.query(api.rooms.searchMessages, {
            companyId: input.serverId as Id<"companies">,
            query: input.query,
            ...(input.channelId ? { roomId: input.channelId as Id<"chatRooms"> } : {}),
            limit: input.limit,
          });
          return text(matches.map((match) => ({
            id: match.id,
            channelId: match.roomId,
            channelName: match.roomName,
            authorName: match.authorName,
            content: match.content,
            createdAt: match.createdAt,
          })));
        }
        case "post_message": {
          const input = parseArguments(z.object({
            channelId: channelIdSchema,
            content: z.string().trim().min(1).max(4000),
          }).strict(), args);
          const result = await client.mutation(api.rooms.send, {
            roomId: input.channelId as Id<"chatRooms">,
            content: input.content,
          });
          return text({ sent: Boolean(result.messageId), messageId: result.messageId });
        }
        default:
          return { content: [{ type: "text", text: `Unknown tool: ${name}` }], isError: true };
      }
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "SYMDash request failed";
      return { content: [{ type: "text", text: message }], isError: true };
    }
  });

  return server;
}
