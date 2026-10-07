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
import { getMcpIssuer } from "./origin";
import { sidebarAppHtml } from "./sidebar-app";

type McpTool = {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  icons: Array<Record<string, unknown>>;
  annotations: Record<string, unknown>;
  securitySchemes: Array<Record<string, unknown>>;
  _meta: Record<string, unknown>;
};

// Bump this resource identity when the embedded website bootstrap contract
// changes so ChatGPT doesn't keep a stale launcher or auth bridge.
const SIDEBAR_RESOURCE_URI = "ui://symdash/website-v5";
const LEGACY_SIDEBAR_RESOURCE_URIS = new Set([
  "ui://symdash/workspace-v2",
  "ui://symdash/workspace-v3",
  "ui://symdash/workspace-v4",
]);
const MCP_APP_HTML_MIME_TYPE = "text/html;profile=mcp-app";
const isSidebarResourceUri = (uri: string) =>
  uri === SIDEBAR_RESOURCE_URI ||
  LEGACY_SIDEBAR_RESOURCE_URIS.has(uri) ||
  /^ui:\/\/symdash\/(?:workspace|website)-[a-f0-9]{12}$/.test(uri);

function symdashIcon() {
  return {
    src: `${getMcpIssuer()}/symdash-app.svg`,
    mimeType: "image/svg+xml",
    sizes: ["any"],
  };
}

function buildTools(): McpTool[] {
  const openAiUiMetadata = OpenAIUiToolMetadataSchema.parse({
    entrypoints: [{ type: "global" }, { type: "thread" }],
  }) satisfies OpenAIUiToolMetadata;

  return [{
    name: "open_symdash",
    title: "Open SYMDash",
    description:
      "Open the live SYMDash website in ChatGPT. Sign in on the SYMDash page to access your account; ChatGPT does not receive a SYMDash session.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    outputSchema: {
      type: "object",
      properties: { opened: { type: "boolean" } },
      required: ["opened"],
      additionalProperties: false,
    },
    icons: [symdashIcon()],
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
    securitySchemes: [{ type: "noauth" }],
    _meta: {
      ui: { resourceUri: SIDEBAR_RESOURCE_URI },
      "openai/outputTemplate": SIDEBAR_RESOURCE_URI,
      "openai/ui": openAiUiMetadata,
    },
  }];
}

export function createMcpServer() {
  const tools = buildTools();
  const server = new Server(
    {
      name: "symdash-community",
      title: "SYMDash Website",
      version: "1.0.4",
      websiteUrl: getMcpIssuer(),
      icons: [symdashIcon()],
    },
    {
      capabilities: {
        tools: { listChanged: false },
        resources: { listChanged: false },
      },
      instructions:
        "This connector only opens the SYMDash website. Users authenticate directly on SYMDash inside the website frame. It has no SYMDash user token and cannot read or change account data through ChatGPT tools.",
    },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: tools.map((tool) => ({
      ...tool,
      _meta: { ...tool._meta, securitySchemes: tool.securitySchemes },
    })),
  } as never));

  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: [{
      uri: SIDEBAR_RESOURCE_URI,
      name: "SYMDash Website",
      description:
        "The live SYMDash website. Sign in inside the website to access your account.",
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

  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    if (params.name !== "open_symdash") {
      throw new McpError(ErrorCode.MethodNotFound, "Unknown SYMDash tool");
    }
    if (Object.keys(params.arguments ?? {}).length > 0) {
      throw new McpError(ErrorCode.InvalidParams, "open_symdash takes no arguments");
    }
    return {
      content: [{ type: "text", text: "The SYMDash website is opening in this app." }],
      structuredContent: { opened: true },
    };
  });

  return server;
}
