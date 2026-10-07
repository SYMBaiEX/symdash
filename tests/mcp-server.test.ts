import { test } from "node:test";
import assert from "node:assert/strict";
import { LATEST_PROTOCOL_VERSION } from "@modelcontextprotocol/sdk/types.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createMcpServer } from "../lib/mcp/server";

test("stateless MCP server publishes OpenAI entrypoints and tool-level OAuth requirements", async () => {
  process.env.NEXT_PUBLIC_SITE_URL = "https://symdash.com";
  const send = async (body: Record<string, unknown>) => {
    const server = createMcpServer(null);
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await server.connect(transport);
    try {
      return await transport.handleRequest(
        new Request("https://symdash.com/api/mcp", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
          },
          body: JSON.stringify(body),
        }),
      );
    } finally {
      await server.close();
      await transport.close();
    }
  };

  const initialized = await send({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: LATEST_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: "test-client", version: "1.0.0" },
    },
  });
  assert.equal(initialized.status, 200);
  await send({ jsonrpc: "2.0", method: "notifications/initialized" });

  const listed = await send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  const listBody = await listed.json() as { result: { tools: Array<Record<string, unknown>> } };
  const tools = listBody.result.tools;
  const openTool = tools.find((tool) => tool.name === "open_symdash");
  const embedTool = tools.find((tool) => tool.name === "create_embed_session");
  const profileTool = tools.find((tool) => tool.name === "get_profile");
  const writeTool = tools.find((tool) => tool.name === "post_message");
  assert.ok(openTool);
  assert.ok(embedTool);
  assert.ok(profileTool);
  assert.ok(writeTool);
  assert.deepEqual(
    (openTool._meta as { "openai/ui": { entrypoints: Array<{ type: string }> } })[
      "openai/ui"
    ].entrypoints.map((item) => item.type),
    ["global", "thread"],
  );
  assert.equal(
    (openTool._meta as { ui: { resourceUri: string } }).ui.resourceUri,
    "ui://symdash/workspace-v4",
  );
  assert.equal(
    (openTool._meta as { "openai/outputTemplate": string })[
      "openai/outputTemplate"
    ],
    "ui://symdash/workspace-v4",
  );
  assert.equal(
    ((openTool._meta as { ui: { visibility?: string[] } }).ui.visibility),
    undefined,
  );
  assert.match(JSON.stringify(openTool.icons), /symdash-app\.svg/);
  assert.deepEqual(openTool.securitySchemes, [{ type: "noauth" }]);
  assert.deepEqual(embedTool.securitySchemes, [
    { type: "noauth" },
    { type: "oauth2", scopes: ["symdash:app"] },
  ]);
  assert.deepEqual(
    (embedTool._meta as { securitySchemes: unknown[] }).securitySchemes,
    embedTool.securitySchemes,
  );
  assert.deepEqual(
    (embedTool._meta as { ui: { visibility: string[] } }).ui.visibility,
    ["app"],
  );
  assert.equal((profileTool._meta as { "openai/profile": boolean })["openai/profile"], true);
  assert.deepEqual(writeTool.securitySchemes, [
    { type: "noauth" },
    { type: "oauth2", scopes: ["symdash:write"] },
  ]);
  assert.equal((writeTool.annotations as { destructiveHint: boolean }).destructiveHint, true);

  const listedResources = await send({ jsonrpc: "2.0", id: 3, method: "resources/list" });
  const resourcesBody = await listedResources.json() as {
    result: { resources: Array<{ uri: string; mimeType: string }> };
  };
  assert.deepEqual(resourcesBody.result.resources, [
    {
      uri: "ui://symdash/workspace-v4",
      name: "SYMDash Website",
      description: "The live SYMDash website, embedded with the signed-in member's workspace.",
      mimeType: "text/html;profile=mcp-app",
    },
  ]);

  const readResource = await send({
    jsonrpc: "2.0",
    id: 4,
    method: "resources/read",
    params: { uri: "ui://symdash/workspace-v4" },
  });
  const resourceBody = await readResource.json() as {
    result: { contents: Array<{ mimeType: string; text: string; _meta: Record<string, unknown> }> };
  };
  const appResource = resourceBody.result.contents[0];
  assert.equal(appResource.mimeType, "text/html;profile=mcp-app");
  assert.match(appResource.text, /SYMDASH IN CHATGPT/);
  assert.match(appResource.text, /id='symdash-site-frame'/);
  assert.match(appResource.text, /data-site-origin='https:\/\/symdash.com'/);
  assert.match(appResource.text, /api\/mcp\/assets\/current\/app\.js/);
  assert.match(appResource.text, /frame-src https:\/\/symdash.com/);
  const appMeta = appResource._meta.ui as {
    csp: { connectDomains: string[]; frameDomains: string[]; resourceDomains: string[] };
  };
  assert.deepEqual(appMeta.csp.frameDomains, ["https://symdash.com"]);
  assert.deepEqual(appMeta.csp.connectDomains, []);
  assert.deepEqual(appMeta.csp.resourceDomains, ["https://symdash.com"]);
  assert.equal(
    (appResource._meta["openai/ui"] as { preferredDisplayMode: string }).preferredDisplayMode,
    "fullscreen",
  );

  for (const legacyUri of [
    "ui://symdash/workspace-v2",
    "ui://symdash/workspace-v3",
    "ui://symdash/workspace-6381dd48e7c9",
  ]) {
    const legacyResource = await send({
      jsonrpc: "2.0",
      id: 7,
      method: "resources/read",
      params: { uri: legacyUri },
    });
    const legacyBody = await legacyResource.json() as {
      result: { contents: Array<{ uri: string; mimeType: string; text: string }> };
    };
    assert.equal(legacyBody.result.contents[0].uri, legacyUri);
    assert.equal(legacyBody.result.contents[0].mimeType, "text/html;profile=mcp-app");
    assert.match(legacyBody.result.contents[0].text, /api\/mcp\/assets\/current\/app\.js/);
  }

  const openResult = await send({
    jsonrpc: "2.0",
    id: 5,
    method: "tools/call",
    params: { name: "open_symdash", arguments: {} },
  });
  const openBody = await openResult.json() as { result: { content: Array<{ text: string }>; structuredContent: { opened: boolean } } };
  assert.match(openBody.result.content[0].text, /inside ChatGPT/);
  assert.deepEqual(openBody.result.structuredContent, { opened: true });

  const unauthenticated = await send({
    jsonrpc: "2.0",
    id: 6,
    method: "tools/call",
    params: { name: "get_profile", arguments: {} },
  });
  const authBody = await unauthenticated.json() as { result: { isError: boolean; _meta: Record<string, string[]> } };
  assert.equal(authBody.result.isError, true);
  assert.match(authBody.result._meta["mcp/www_authenticate"][0], /resource_metadata=/);
  assert.match(authBody.result._meta["mcp/www_authenticate"][0], /error="invalid_token"/);
});
