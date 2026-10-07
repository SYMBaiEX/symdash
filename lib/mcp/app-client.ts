import {
  App,
  McpUiResourceTeardownRequestSchema,
  PostMessageTransport,
} from "@modelcontextprotocol/ext-apps";

const APP_VERSION = "4.0.0";
const EMBED_CODE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

type ToolResult = {
  isError?: boolean;
  content?: unknown;
  _meta?: unknown;
};

function byId<T extends HTMLElement>(id: string) {
  const target = document.getElementById(id);
  if (!target) throw new Error(`SYMDash app is missing ${id}`);
  return target as T;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function resultText(result: ToolResult) {
  if (!Array.isArray(result.content)) return "";
  const part = result.content.find(
    (item) =>
      isRecord(item) &&
      item.type === "text" &&
      typeof item.text === "string",
  );
  return isRecord(part) && typeof part.text === "string" ? part.text : "";
}

const mount = byId<HTMLDivElement>("workspace-mount");
const frame = byId<HTMLIFrameElement>("symdash-site-frame");
const status = byId<HTMLElement>("app-status");
const title = byId<HTMLHeadingElement>("status-title");
const detail = byId<HTMLParagraphElement>("status-detail");
const retry = byId<HTMLButtonElement>("retry");
const rawSiteOrigin = mount.dataset.siteOrigin;
if (!rawSiteOrigin) throw new Error("SYMDash site origin is missing");
const parsedSiteOrigin = new URL(rawSiteOrigin);
if (parsedSiteOrigin.origin !== rawSiteOrigin) {
  throw new Error("SYMDash site origin must be a canonical origin");
}
const siteOrigin = parsedSiteOrigin.origin;

const app = new App(
  { name: "SYMDash Website", version: APP_VERSION },
  { availableDisplayModes: ["fullscreen"] },
  { autoResize: false, strict: true },
);

let launchAttempt = 0;
let loadTimeout = 0;
let renewal: Promise<void> | null = null;

function showFailure(message: string) {
  window.clearTimeout(loadTimeout);
  title.textContent = "SYMDash could not open";
  detail.textContent = message;
  retry.hidden = false;
  retry.disabled = false;
  status.hidden = false;
}

async function requestEmbedCode() {
  const rawResult = await app.callServerTool(
    { name: "create_embed_session", arguments: {} },
    { timeout: 20_000 },
  );
  const result = rawResult as unknown as ToolResult;
  if (result.isError) {
    throw new Error(
      resultText(result) || "ChatGPT could not authorize the SYMDash session.",
    );
  }
  const meta = result._meta;
  const code = isRecord(meta) ? meta.embedCode : undefined;
  if (typeof code !== "string" || !EMBED_CODE_PATTERN.test(code)) {
    throw new Error("ChatGPT did not return a valid SYMDash session handoff.");
  }
  return code;
}

async function launchWebsite() {
  const attempt = ++launchAttempt;
  window.clearTimeout(loadTimeout);
  retry.disabled = true;
  retry.hidden = true;
  title.textContent = "Opening SYMDash…";
  detail.textContent = "Starting the live website in a secure, temporary session.";
  status.hidden = false;
  frame.classList.remove("ready");

  try {
    const code = await requestEmbedCode();
    if (attempt !== launchAttempt) return;
    const url = new URL("/command-center", siteOrigin);
    url.searchParams.set("mcp_embed", "1");
    url.hash = code;
    frame.src = url.toString();
    loadTimeout = window.setTimeout(() => {
      if (
        attempt === launchAttempt &&
        !frame.classList.contains("ready")
      ) {
        showFailure(
          "The live website did not finish opening. Retry, or reconnect SYMDash in ChatGPT if authorization was declined.",
        );
      }
    }, 25_000);
  } catch (error) {
    if (attempt !== launchAttempt) return;
    showFailure(
      error instanceof Error
        ? error.message
        : "ChatGPT could not start a SYMDash website session.",
    );
  }
}

function renewWebsiteSession() {
  if (renewal) return;
  renewal = (async () => {
    const code = await requestEmbedCode();
    const target = frame.contentWindow;
    if (!target) throw new Error("The SYMDash website frame is unavailable.");
    target.postMessage({ type: "symdash:embed-code", code }, siteOrigin);
  })()
    .catch(() => {
      showFailure(
        "The embedded website session expired. Retry to reconnect SYMDash.",
      );
    })
    .finally(() => {
      renewal = null;
    });
}

function onFrameMessage(event: MessageEvent) {
  if (event.source !== frame.contentWindow || event.origin !== siteOrigin) return;
  if (!isRecord(event.data) || typeof event.data.type !== "string") return;

  if (event.data.type === "symdash:embed-ready") {
    window.clearTimeout(loadTimeout);
    frame.classList.add("ready");
    status.hidden = true;
    return;
  }
  if (event.data.type === "symdash:embed-error") {
    showFailure(
      "The live website could not start its secure session. Retry or reconnect SYMDash in ChatGPT.",
    );
    return;
  }
  if (event.data.type === "symdash:embed-renew") {
    renewWebsiteSession();
  }
}

async function start() {
  retry.addEventListener("click", () => void launchWebsite());
  window.addEventListener("message", onFrameMessage);
  app.setRequestHandler(McpUiResourceTeardownRequestSchema, async () => {
    launchAttempt++;
    window.clearTimeout(loadTimeout);
    return {};
  });

  try {
    await app.connect(new PostMessageTransport(window.parent, window.parent));
    await launchWebsite();
  } catch {
    showFailure("ChatGPT could not connect to the SYMDash app session.");
  }
}

window.addEventListener(
  "pagehide",
  () => {
    window.clearTimeout(loadTimeout);
    window.removeEventListener("message", onFrameMessage);
    void app.close();
  },
  { once: true },
);
void start();
