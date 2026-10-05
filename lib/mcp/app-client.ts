import {
  App,
  McpUiResourceTeardownRequestSchema,
  PostMessageTransport,
} from "@modelcontextprotocol/ext-apps";

const APP_VERSION = "1.0.3";
const EMBED_CODE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

function element<T extends HTMLElement>(id: string) {
  const target = document.getElementById(id);
  if (!target) throw new Error(`SYMDash app is missing ${id}`);
  return target as T;
}

const root = element<HTMLDivElement>("app");
const issuer = root.dataset.issuer;
if (!issuer) throw new Error("SYMDash app is missing its issuer");

const issuerUrl = new URL(issuer);
if (issuerUrl.protocol !== "https:" && issuerUrl.hostname !== "localhost") {
  throw new Error("SYMDash app requires a secure HTTPS issuer");
}

const frame = element<HTMLIFrameElement>("workspace-frame");
const veil = element<HTMLElement>("veil");
const title = element<HTMLElement>("veil-title");
const copy = element<HTMLElement>("veil-copy");
const foot = element<HTMLElement>("veil-foot");
const retry = element<HTMLButtonElement>("retry");
const refresh = element<HTMLButtonElement>("refresh");
const statusText = element<HTMLElement>("status-text");
const statusDot = element<HTMLElement>("status-dot");

const app = new App(
  { name: "SYMDash Workspace", version: APP_VERSION },
  { availableDisplayModes: ["fullscreen"] },
  { autoResize: false, strict: true },
);

let hostConnected = false;
let renewTimer = 0;
let readyTimer = 0;
let activeAttempt = 0;
let renewing = false;

function clearTimers() {
  if (readyTimer) window.clearTimeout(readyTimer);
  if (renewTimer) window.clearInterval(renewTimer);
  readyTimer = 0;
  renewTimer = 0;
}

function teardownWorkspace() {
  clearTimers();
  activeAttempt = 0;
  frame.src = "about:blank";
}

function showError(
  message: string,
  footText = "In ChatGPT app settings, reconnect SYMDash and approve workspace access.",
  retryText = "Reconnect SYMDash",
) {
  clearTimers();
  activeAttempt = 0;
  frame.hidden = true;
  frame.src = "about:blank";
  veil.hidden = false;
  title.textContent = "Reconnect SYMDash";
  copy.textContent = message;
  foot.textContent = footText;
  retry.textContent = retryText;
  retry.hidden = false;
  statusText.textContent = "Needs reconnection";
  statusDot.classList.remove("connected");
}

function showWorkspace(attempt: number) {
  if (attempt !== activeAttempt) return;
  if (readyTimer) window.clearTimeout(readyTimer);
  readyTimer = 0;
  veil.hidden = true;
  frame.hidden = false;
  statusText.textContent = "Connected to your SYMDash account";
  statusDot.classList.add("connected");
}

function errorMessage(result: { content?: unknown }) {
  const content = result.content;
  if (!Array.isArray(content)) return "SYMDash could not start the secure workspace session.";
  const text = content.find(
    (part): part is { text: string } =>
      Boolean(part) && typeof part === "object" &&
      "text" in part && typeof part.text === "string",
  )?.text;
  if (text?.includes("symdash:app")) {
    return "This connection needs full workspace access before SYMDash can open here.";
  }
  return text || "SYMDash could not start the secure workspace session.";
}

async function createCode() {
  const result = await app.callServerTool({
    name: "create_embed_session",
    arguments: {},
  }, { timeout: 15_000 });
  if (result.isError) throw new Error(errorMessage(result));
  const code = result._meta?.embedCode;
  if (typeof code !== "string" || !EMBED_CODE_PATTERN.test(code)) {
    throw new Error("SYMDash returned an invalid session handoff.");
  }
  return code;
}

async function openWorkspace(attempt: number) {
  const code = await createCode();
  if (attempt !== activeAttempt) return;

  statusText.textContent = "Loading SYMDash…";
  copy.textContent = "Your secure session is ready. SYMDash is opening inside this panel.";
  foot.textContent = "Waiting for the workspace to finish starting.";
  const workspaceUrl = new URL("/command-center", issuerUrl);
  workspaceUrl.searchParams.set("mcp_embed", "1");
  workspaceUrl.hash = code;
  frame.src = workspaceUrl.toString();

  readyTimer = window.setTimeout(() => {
    if (attempt !== activeAttempt) return;
    showError(
      "SYMDash did not finish opening inside ChatGPT.",
      "The secure session was created, but the workspace did not finish starting. Reload to try again.",
      "Retry opening SYMDash",
    );
  }, 45_000);
}

async function renewWorkspaceSession() {
  if (renewing || !frame.contentWindow) return;
  renewing = true;
  try {
    const code = await createCode();
    frame.contentWindow.postMessage({ type: "symdash:embed-code", code }, issuerUrl.origin);
  } catch (error) {
    showError(error instanceof Error ? error.message : "The SYMDash connection needs to be refreshed.");
  } finally {
    renewing = false;
  }
}

async function startWorkspace() {
  const attempt = ++activeAttempt;
  clearTimers();
  frame.src = "about:blank";
  frame.hidden = true;
  retry.hidden = true;
  title.textContent = "Opening SYMDash";
  copy.textContent = "Connecting your ChatGPT app to the SYMDash workspace you already use.";
  foot.textContent = "Creating a secure workspace session.";
  statusText.textContent = "Connecting securely…";
  statusDot.classList.remove("connected");
  veil.hidden = false;

  try {
    if (!hostConnected) {
      await app.connect(new PostMessageTransport(window.parent, window.parent));
      hostConnected = true;
    }
    await openWorkspace(attempt);
  } catch (error) {
    showError(
      error instanceof Error ? error.message : "ChatGPT could not initialize the SYMDash app connection.",
      "Reconnect SYMDash in ChatGPT settings, then reopen the workspace.",
      hostConnected ? "Retry opening SYMDash" : "Retry connection",
    );
  }
}

app.setRequestHandler(McpUiResourceTeardownRequestSchema, async () => {
  teardownWorkspace();
  return {};
});

frame.addEventListener("load", () => {
  if (activeAttempt && frame.src !== "about:blank" && new URL(frame.src).origin === issuerUrl.origin) {
    statusText.textContent = "Starting workspace…";
    foot.textContent = "The workspace page loaded; finishing secure sign-in.";
  }
});

frame.addEventListener("error", () => {
  if (activeAttempt) {
    showError(
      "The SYMDash workspace could not be loaded inside ChatGPT.",
      "Check your connection, then reload the workspace to try again.",
      "Retry opening SYMDash",
    );
  }
});

window.addEventListener("message", (event: MessageEvent<unknown>) => {
  if (event.source !== frame.contentWindow || event.origin !== issuerUrl.origin) return;
  const message = event.data as { type?: unknown } | null;
  if (message?.type === "symdash:embed-ready") {
    showWorkspace(activeAttempt);
    if (renewTimer) window.clearInterval(renewTimer);
    renewTimer = window.setInterval(() => void renewWorkspaceSession(), 8 * 60 * 1000);
  } else if (message?.type === "symdash:embed-renew" || message?.type === "symdash:embed-error") {
    void renewWorkspaceSession();
  } else if (message?.type === "symdash:embed-signed-out") {
    showError(
      "You signed out of the embedded SYMDash workspace.",
      "Reconnect SYMDash when you are ready to open your workspace again.",
    );
  }
});

window.addEventListener("pagehide", () => {
  teardownWorkspace();
  app.close();
}, { once: true });

retry.addEventListener("click", () => void startWorkspace());
refresh.addEventListener("click", () => {
  if (frame.hidden) void startWorkspace();
  else {
    try {
      frame.contentWindow?.location.reload();
    } catch {
      void startWorkspace();
    }
  }
});

void startWorkspace();
