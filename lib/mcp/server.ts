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
import { MCP_READ_SCOPE, MCP_WRITE_SCOPE } from "./scopes";
import { getMcpIssuer } from "./oauth";
import { convexClientAs } from "./convex";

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
const SIDEBAR_RESOURCE_URI = "ui://symdash/community";
const MCP_APP_HTML_MIME_TYPE = "text/html;profile=mcp-app";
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

function escapeAttribute(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function sidebarAppHtml(identity: McpIdentity) {
  const appUrl = escapeAttribute(new URL("/command-center", getMcpIssuer()).toString());
  const connectionMessage = identity
    ? "Your SYMDash account is connected to ChatGPT."
    : "Connect your SYMDash account in ChatGPT app settings to use member tools.";

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>SYMDash Community</title>
    <style>
      :root { color-scheme: dark; font-family: Inter, ui-sans-serif, system-ui, sans-serif; background: #080b10; color: #edf3f8; }
      * { box-sizing: border-box; }
      body { margin: 0; min-height: 100vh; padding: clamp(24px, 6vw, 64px); background: radial-gradient(ellipse at 15% 0%, #15314a 0, #080b10 55%); }
      main { width: min(100%, 780px); margin: 0 auto; }
      .eyebrow { display: flex; align-items: center; gap: 10px; color: #91d8f4; font-size: 12px; font-weight: 700; letter-spacing: .16em; text-transform: uppercase; }
      .eyebrow svg { width: 24px; height: 24px; }
      h1 { margin: 34px 0 12px; max-width: 620px; font-size: clamp(36px, 7vw, 64px); line-height: .98; letter-spacing: -.055em; }
      .intro { max-width: 590px; color: #aab9c6; font-size: 17px; line-height: 1.65; }
      .status { display: flex; align-items: center; gap: 10px; margin: 30px 0; color: #c9d8e4; font-size: 14px; }
      .dot { width: 8px; height: 8px; border-radius: 50%; background: #7b8a96; }
      .dot.connected { background: #7ed9ad; box-shadow: 0 0 14px #7ed9ad88; }
      .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; margin: 32px 0 48px; }
      .primary { display: inline-flex; align-items: center; justify-content: center; min-height: 48px; padding: 0 20px; border-radius: 12px; background: #8ed7f5; color: #07111a; font-size: 14px; font-weight: 750; text-decoration: none; }
      .primary:hover { background: #b0e8fb; }
      .secondary { color: #b2c4d2; font-size: 14px; text-decoration: none; }
      .secondary:hover { color: #fff; }
      .grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
      .card { min-height: 118px; padding: 18px; border: 1px solid #263746; border-radius: 14px; background: #101720cc; }
      .card b { display: block; margin-bottom: 8px; font-size: 14px; }
      .card span { color: #91a3b2; font-size: 12px; line-height: 1.5; }
      footer { margin-top: 24px; color: #708291; font-size: 12px; }
      @media (max-width: 620px) { .grid { grid-template-columns: 1fr; } .card { min-height: auto; } }
    </style>
  </head>
  <body>
    <main>
      <div class="eyebrow"><svg viewBox="0 0 20 20" aria-hidden="true"><ellipse cx="10" cy="10" rx="8.1" ry="3.4" fill="none" stroke="currentColor" stroke-width="1.1" transform="rotate(-28 10 10)" opacity=".8"/><path d="M10 1.9 11.3 8.7 18.1 10l-6.8 1.3L10 18.1l-1.3-6.8L1.9 10l6.8-1.3L10 1.9Z" fill="currentColor"/></svg> SYMDash Community</div>
      <h1>Your community,<br />ready to move.</h1>
      <p class="intro">Open your SYMDash workspace, or ask ChatGPT to find members, browse your servers and channels, and read recent conversations.</p>
      <div class="status"><span class="dot${identity ? " connected" : ""}" aria-hidden="true"></span>${connectionMessage}</div>
      <div class="actions">
        <a class="primary" href="${appUrl}" target="_blank" rel="noopener noreferrer">Open full SYMDash</a>
        <a class="secondary" href="${escapeAttribute(`${getMcpIssuer()}/settings`)}" target="_blank" rel="noopener noreferrer">Manage SYMDash settings</a>
      </div>
      <section class="grid" aria-label="Available ChatGPT tools">
        <div class="card"><b>Find people</b><span>Search public handles and member names.</span></div>
        <div class="card"><b>Explore channels</b><span>Browse servers and read channels your account can access.</span></div>
        <div class="card"><b>Join the conversation</b><span>Ask ChatGPT to draft a message; confirm the channel and text before posting.</span></div>
      </section>
      <footer>Private channel access follows your SYMDash account permissions.</footer>
    </main>
  </body>
</html>`;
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
    entrypoints: [
      {
        type: "global",
        quickAction: {
          title: "Open SYMDash",
          icons: [symdashIcon()],
          target: { type: "tool", name: "open_symdash", arguments: {} },
        },
      },
      { type: "thread" },
    ],
  }) satisfies OpenAIUiToolMetadata;
  return [
  {
    name: "open_symdash",
    title: "Open SYMDash",
    description: "Open the SYMDash sidebar app and launch the first-party community client.",
    inputSchema: emptySchema,
    outputSchema: { type: "object", properties: { url: { type: "string" } }, required: ["url"], additionalProperties: false },
    icons: [symdashIcon()],
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    securitySchemes: [{ type: "noauth" }],
    _meta: {
      ui: { resourceUri: SIDEBAR_RESOURCE_URI, visibility: ["app"] },
      "openai/ui": openAiUiMetadata,
    },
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
      version: "1.0.0",
      websiteUrl: getMcpIssuer(),
      icons: [symdashIcon()],
    },
    {
      capabilities: { tools: { listChanged: false }, resources: { listChanged: false } },
      instructions: "Use SYMDash only within the signed-in user's membership and channel permissions. Ask for user confirmation before post_message.",
    },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools } as never));
  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: [{
      uri: SIDEBAR_RESOURCE_URI,
      name: "SYMDash Community",
      description: "The SYMDash sidebar app for opening the full community client and using member-scoped tools.",
      mimeType: MCP_APP_HTML_MIME_TYPE,
    }],
  }));
  server.setRequestHandler(ReadResourceRequestSchema, async ({ params }) => {
    if (params.uri !== SIDEBAR_RESOURCE_URI) {
      throw new McpError(ErrorCode.InvalidParams, "Unknown SYMDash app resource");
    }
    return {
      contents: [{
        uri: SIDEBAR_RESOURCE_URI,
        mimeType: MCP_APP_HTML_MIME_TYPE,
        text: sidebarAppHtml(identity),
        _meta: {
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
      const url = `${getMcpIssuer()}/command-center`;
      return {
        content: [{ type: "text", text: `SYMDash Community is ready. Open [SYMDash](${url}) to use the full community client.` }],
        structuredContent: { url, connected: Boolean(identity) },
      };
    }

    const requiredScope = name === "post_message" ? MCP_WRITE_SCOPE : MCP_READ_SCOPE;
    if (!hasScope(identity, requiredScope)) {
      const message = identity
        ? `This action requires ${requiredScope}. Reconnect SYMDash in your OpenAI app and approve that permission.`
        : "Connect your SYMDash account to your OpenAI app to use this tool.";
      return error(message, requiredScope, identity ? "insufficient_scope" : "invalid_token");
    }

    try {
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
