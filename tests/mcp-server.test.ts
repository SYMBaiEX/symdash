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
    "ui://symdash/workspace-v2",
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
  assert.deepEqual(resourcesBody.result.resources, [{
    uri: "ui://symdash/workspace-v2",
    name: "SYMDash Workspace",
    description: "The full SYMDash community client embedded in ChatGPT.",
    mimeType: "text/html;profile=mcp-app",
  }]);

  const readResource = await send({
    jsonrpc: "2.0",
    id: 4,
    method: "resources/read",
    params: { uri: "ui://symdash/workspace-v2" },
  });
  const resourceBody = await readResource.json() as {
    result: { contents: Array<{ mimeType: string; text: string; _meta: Record<string, unknown> }> };
  };
  const appResource = resourceBody.result.contents[0];
  assert.equal(appResource.mimeType, "text/html;profile=mcp-app");
  assert.match(appResource.text, /SYMDash Workspace/);
  assert.match(appResource.text, /workspace-frame/);
  assert.doesNotMatch(appResource.text, /Open full SYMDash/);
  assert.match(appResource.text, /appInfo:\s*\{\s*name:\s*"SYMDash Workspace",\s*version:\s*"1\.0\.1"\s*\}/);
  assert.match(appResource.text, /protocolVersion:\s*"2026-01-26"/);
  assert.match(appResource.text, /transport\.request\("ui\/initialize"/);
  assert.match(appResource.text, /transport\.notify\("ui\/notifications\/initialized"/);
  assert.match(appResource.text, /45000/);
  assert.match(appResource.text, /SYMDash did not finish opening inside ChatGPT/);
  assert.match(appResource.text, /ui\/resource-teardown/);
  const appMeta = appResource._meta.ui as {
    csp: { frameDomains: string[] };
    permissions: { microphone?: Record<string, never>; clipboardWrite?: Record<string, never> };
  };
  assert.deepEqual(appMeta.csp.frameDomains, ["https://symdash.com"]);
  assert.ok(appMeta.permissions?.microphone);
  assert.ok(appMeta.permissions?.clipboardWrite);
  assert.equal(
    (appResource._meta["openai/ui"] as { preferredDisplayMode: string }).preferredDisplayMode,
    "fullscreen",
  );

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
