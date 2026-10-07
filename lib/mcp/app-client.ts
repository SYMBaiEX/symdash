import {
  App,
  McpUiResourceTeardownRequestSchema,
  PostMessageTransport,
} from "@modelcontextprotocol/ext-apps";

const APP_VERSION = "5.0.0";

function byId<T extends HTMLElement>(id: string) {
  const target = document.getElementById(id);
  if (!target) throw new Error(`SYMDash app is missing ${id}`);
  return target as T;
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

const app = new App(
  { name: "SYMDash Website", version: APP_VERSION },
  { availableDisplayModes: ["fullscreen"] },
  { autoResize: false, strict: true },
);

let launchAttempt = 0;
let loadTimeout = 0;

function showFailure(message: string) {
  window.clearTimeout(loadTimeout);
  title.textContent = "SYMDash could not open";
  detail.textContent = message;
  retry.hidden = false;
  retry.disabled = false;
  status.hidden = false;
}

function launchWebsite() {
  const attempt = ++launchAttempt;
  window.clearTimeout(loadTimeout);
  retry.disabled = true;
  retry.hidden = true;
  title.textContent = "Opening SYMDash…";
  detail.textContent = "Loading the live SYMDash website. Sign in on SYMDash to continue.";
  status.hidden = false;
  frame.classList.remove("ready");

  const url = new URL("/command-center", rawSiteOrigin);
  url.searchParams.set("mcp_embed", "1");
  frame.src = url.toString();
  loadTimeout = window.setTimeout(() => {
    if (attempt === launchAttempt && !frame.classList.contains("ready")) {
      showFailure("The SYMDash website did not finish loading. Retry or open it in your browser.");
    }
  }, 30_000);
}

function onFrameLoad() {
  window.clearTimeout(loadTimeout);
  frame.classList.add("ready");
  status.hidden = true;
}

async function start() {
  frame.addEventListener("load", onFrameLoad);
  retry.addEventListener("click", launchWebsite);
  app.setRequestHandler(McpUiResourceTeardownRequestSchema, async () => {
    launchAttempt++;
    window.clearTimeout(loadTimeout);
    return {};
  });

  try {
    await app.connect(new PostMessageTransport(window.parent, window.parent));
    launchWebsite();
  } catch {
    showFailure("ChatGPT could not initialize the SYMDash website app. Reopen it from the sidebar.");
  }
}

window.addEventListener(
  "pagehide",
  () => {
    window.clearTimeout(loadTimeout);
    frame.removeEventListener("load", onFrameLoad);
    void app.close();
  },
  { once: true },
);
void start();
