import {
  App,
  McpUiResourceTeardownRequestSchema,
  PostMessageTransport,
} from "@modelcontextprotocol/ext-apps";

const APP_VERSION = "3.0.0";

type Server = { id: string; name: string; status: string };
type Channel = { id: string; name: string; topic: string | null; kind: string };
type Message = { id: string; author: string; content: string; createdAt: number };
type SearchResult = {
  id: string;
  channelId: string;
  channelName: string;
  authorName: string;
  content: string;
  createdAt: number;
};
type Profile = { id: string; displayName: string; handle: string | null };
type ToolResult = {
  isError?: boolean;
  content?: unknown;
  structuredContent?: unknown;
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
  if (!Array.isArray(result.content)) return "The SYMDash request did not return a result.";
  return result.content.find(
    (part): part is { type: "text"; text: string } =>
      isRecord(part) && part.type === "text" && typeof part.text === "string",
  )?.text ?? "The SYMDash request did not return a result.";
}

function resultData<T>(result: ToolResult): T {
  if (result.isError) throw new Error(resultText(result));
  const structured = result.structuredContent;
  if (Array.isArray(structured)) return structured as T;
  if (isRecord(structured) && Array.isArray(structured.items)) {
    return structured.items as T;
  }
  if (structured !== undefined) return structured as T;

  const text = resultText(result);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error("SYMDash returned data the workspace could not display.");
  }
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label: string, className: string, onClick: () => void) {
  const node = element("button", className, label);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

const startup = byId<HTMLElement>("startup");
const startupStatus = byId<HTMLElement>("startup-status");
const mount = byId<HTMLDivElement>("workspace-mount");
const app = new App(
  { name: "SYMDash Workspace", version: APP_VERSION },
  { availableDisplayModes: ["fullscreen"] },
  { autoResize: false, strict: true },
);

let profile: Profile | null = null;
let servers: Server[] = [];
let channels: Channel[] = [];
let activeServer: Server | null = null;
let activeChannel: Channel | null = null;
let channelRequest = 0;
let messageRequest = 0;

async function call<T>(name: string, args: Record<string, unknown> = {}) {
  const result = await app.callServerTool({ name, arguments: args }, { timeout: 20_000 });
  return resultData<T>(result as ToolResult);
}

function workspaceShell() {
  mount.innerHTML = `<div class="workspace-app">
    <header class="topbar">
      <div class="brand"><span class="brand-mark" aria-hidden="true">S</span><span>SYMDash</span><span class="brand-subtitle">Community</span></div>
      <div class="topbar-actions"><span id="connection-status" class="connection-status" role="status" aria-live="polite">Connecting</span><span id="profile-name" class="profile-name"></span><button id="refresh" class="icon-button" type="button" aria-label="Refresh workspace" title="Refresh workspace">↻</button></div>
    </header>
    <div class="workspace-layout">
      <aside class="sidebar" aria-label="Workspace navigation">
        <div class="side-heading"><span>YOUR SPACES</span><span id="space-count" class="count"></span></div>
        <nav id="server-list" class="server-list" aria-label="Servers"></nav>
        <section id="channel-section" class="channel-section" hidden><div class="side-heading"><span id="channel-heading">CHANNELS</span></div><nav id="channel-list" class="channel-list" aria-label="Channels"></nav></section>
        <div class="sidebar-footer"><span class="online-dot"></span><span>Connected through SYMDash</span></div>
      </aside>
      <main id="main-panel" class="main-panel" tabindex="-1"><div class="welcome"><span class="welcome-orbit" aria-hidden="true">✦</span><p class="eyebrow">YOUR COMMUNITY, IN CHATGPT</p><h1>Choose a space to begin</h1><p class="muted">Select one of your SYMDash servers to browse its channels and conversations.</p><div id="welcome-notice" class="notice" role="status" hidden></div></div></main>
    </div>
  </div>`;

  byId<HTMLButtonElement>("refresh").addEventListener("click", () => void refreshWorkspace());
  updateProfile();
  renderServers();
}

function setStatus(label: string, connected = true) {
  const status = document.getElementById("connection-status");
  if (!status) return;
  status.textContent = label;
  status.classList.toggle("offline", !connected);
}

function updateProfile() {
  const label = document.getElementById("profile-name");
  if (label) label.textContent = profile?.displayName ?? "";
}

function renderServers() {
  const nav = document.getElementById("server-list");
  const count = document.getElementById("space-count");
  if (!nav || !count) return;
  nav.replaceChildren();
  count.textContent = String(servers.length).padStart(2, "0");
  if (servers.length === 0) {
    const empty = element("p", "sidebar-empty", "No SYMDash spaces are available to this account.");
    nav.append(empty);
    return;
  }
  for (const server of servers) {
    const item = button(server.name, `server-item${activeServer?.id === server.id ? " active" : ""}`, () => void selectServer(server));
    item.setAttribute("aria-current", activeServer?.id === server.id ? "page" : "false");
    item.prepend(element("span", "server-glyph", server.name.trim().slice(0, 1).toUpperCase() || "S"));
    nav.append(item);
  }
}

function renderChannels() {
  const section = document.getElementById("channel-section");
  const heading = document.getElementById("channel-heading");
  const nav = document.getElementById("channel-list");
  if (!section || !heading || !nav) return;
  section.hidden = !activeServer;
  heading.textContent = activeServer ? `CHANNELS · ${activeServer.name}` : "CHANNELS";
  nav.replaceChildren();
  if (activeServer && channels.length === 0) {
    nav.append(element("p", "sidebar-empty", "No channels in this space."));
  }
  for (const channel of channels) {
    const item = button(channel.name, `channel-item${activeChannel?.id === channel.id ? " active" : ""}`, () => void selectChannel(channel));
    item.setAttribute("aria-current", activeChannel?.id === channel.id ? "page" : "false");
    item.prepend(element("span", "channel-hash", channel.kind === "voice" ? "◖" : "#"));
    nav.append(item);
  }
}

function showNotice(message: string, isError = false) {
  const panel = document.getElementById("main-panel");
  if (!panel) return;
  let notice = panel.querySelector<HTMLElement>("#workspace-notice");
  if (!notice) {
    notice = element("div", "notice");
    notice.id = "workspace-notice";
    notice.setAttribute("role", "status");
    panel.prepend(notice);
  }
  notice.textContent = message;
  notice.classList.toggle("notice-error", isError);
  notice.hidden = !message;
}

async function selectServer(server: Server) {
  messageRequest++;
  activeServer = server;
  activeChannel = null;
  channels = [];
  renderServers();
  renderChannels();
  renderServerLoading(server);
  setStatus(`Loading ${server.name}`);
  const request = ++channelRequest;
  try {
    const nextChannels = await call<Channel[]>("list_channels", { serverId: server.id });
    if (request !== channelRequest) return;
    channels = nextChannels;
    renderChannels();
    if (channels[0]) await selectChannel(channels[0]);
    else {
      renderEmptyChannels(server);
      setStatus("Connected");
    }
  } catch (error) {
    if (request !== channelRequest) return;
    renderFailure(error instanceof Error ? error.message : "Could not load this space.");
    setStatus("Needs attention", false);
  }
}

function renderServerLoading(server: Server) {
  const panel = byId<HTMLElement>("main-panel");
  panel.replaceChildren();
  const box = element("section", "empty-state");
  box.append(element("p", "eyebrow", "OPENING SPACE"), element("h1", "", server.name), element("p", "muted", "Loading channels you can access…"));
  panel.append(box);
}

function renderEmptyChannels(server: Server) {
  const panel = byId<HTMLElement>("main-panel");
  panel.replaceChildren();
  const box = element("section", "empty-state");
  box.append(element("p", "eyebrow", "SPACE READY"), element("h1", "", server.name), element("p", "muted", "There are no channels available in this space."));
  panel.append(box);
}

async function selectChannel(channel: Channel) {
  activeChannel = channel;
  renderChannels();
  renderConversationLoading(channel);
  setStatus(`Loading #${channel.name}`);
  const request = ++messageRequest;
  try {
    const nextMessages = await call<Message[]>("read_channel", { channelId: channel.id, limit: 50 });
    if (request !== messageRequest) return;
    renderConversation(channel, nextMessages);
    setStatus("Connected");
  } catch (error) {
    if (request !== messageRequest) return;
    renderFailure(error instanceof Error ? error.message : "Could not load this channel.");
    setStatus("Needs attention", false);
  }
}

function renderConversationLoading(channel: Channel) {
  const panel = byId<HTMLElement>("main-panel");
  panel.replaceChildren();
  const box = element("section", "empty-state");
  box.append(element("p", "eyebrow", activeServer?.name ?? "SYMDASH"), element("h1", "", `# ${channel.name}`), element("p", "muted", "Loading recent messages…"));
  panel.append(box);
}

function addMessage(container: HTMLElement, message: Message | SearchResult) {
  const row = element("article", "message-card");
  const meta = element("div", "message-meta");
  meta.append(element("strong", "message-author", "author" in message ? message.author : message.authorName));
  meta.append(element("time", "message-time", new Date(message.createdAt).toLocaleString()));
  row.append(meta, element("p", "message-content", message.content));
  container.append(row);
}

function renderConversation(channel: Channel, rows: Message[]) {
  const panel = byId<HTMLElement>("main-panel");
  panel.replaceChildren();
  const header = element("header", "channel-header");
  const titleGroup = element("div", "channel-title-group");
  titleGroup.append(element("p", "eyebrow", activeServer?.name ?? "SYMDASH"), element("h1", "channel-title", `# ${channel.name}`));
  if (channel.topic) titleGroup.append(element("p", "muted channel-topic", channel.topic));
  const search = element("form", "search-form");
  search.setAttribute("role", "search");
  const input = element("input", "search-input");
  input.type = "search";
  input.name = "query";
  input.placeholder = "Search this space";
  input.setAttribute("aria-label", "Search messages in this space");
  const searchButton = element("button", "secondary-button", "Search");
  searchButton.type = "submit";
  search.append(input, searchButton);
  search.addEventListener("submit", (event) => {
    event.preventDefault();
    const query = input.value.trim();
    if (query) void searchMessages(query);
  });
  header.append(titleGroup, search);

  const list = element("section", "message-list");
  list.setAttribute("aria-label", `Recent messages in ${channel.name}`);
  if (rows.length === 0) list.append(element("p", "empty-messages", "No messages here yet. Start the conversation below."));
  for (const row of rows) addMessage(list, row);
  const composer = element("form", "composer");
  const textArea = element("textarea", "composer-input");
  textArea.name = "content";
  textArea.maxLength = 4000;
  textArea.rows = 3;
  textArea.placeholder = `Message #${channel.name}`;
  textArea.setAttribute("aria-label", `Message ${channel.name}`);
  const composerFooter = element("div", "composer-footer");
  composerFooter.append(element("span", "muted", "Your message will be reviewed before it is sent."));
  const reviewButton = element("button", "primary-button", "Review message");
  reviewButton.type = "submit";
  composerFooter.append(reviewButton);
  composer.append(textArea, composerFooter);
  composer.addEventListener("submit", (event) => {
    event.preventDefault();
    const content = textArea.value.trim();
    if (!content) return;
    renderPostReview(channel, content, () => { textArea.value = ""; });
  });

  panel.append(header, list, composer);
  list.scrollTop = list.scrollHeight;
}

function renderPostReview(channel: Channel, content: string, clearDraft: () => void) {
  const panel = byId<HTMLElement>("main-panel");
  const review = element("section", "review-card");
  review.setAttribute("aria-labelledby", "review-title");
  review.append(element("p", "eyebrow", "CONFIRM BEFORE POSTING"), element("h2", "", `Send to #${channel.name}?`));
  const quote = element("blockquote", "review-content", content);
  quote.id = "review-title";
  review.append(quote);
  const actions = element("div", "review-actions");
  const editButton = button("Keep editing", "secondary-button", () => review.remove());
  let statusUnknown = false;
  const confirmButton = button("Post message", "primary-button", () => {
    confirmButton.disabled = true;
    void (async () => {
      if (statusUnknown) {
        review.remove();
        await selectChannel(channel);
        showNotice("Check whether the message appears in the channel before trying to send it again.");
        return;
      }
      confirmButton.textContent = "Sending…";
      try {
        const result = await call<{ sent: boolean }>("post_message", { channelId: channel.id, content });
        if (!result.sent) throw new Error("SYMDash did not confirm that the message was sent.");
        clearDraft();
        review.remove();
        await selectChannel(channel);
        showNotice("Your message was sent.");
      } catch (error) {
        statusUnknown = true;
        confirmButton.disabled = false;
        confirmButton.textContent = "Check channel first";
        showNotice(
          `${error instanceof Error ? error.message : "SYMDash could not confirm the result."} Check the channel before trying to send this message again.`,
          true,
        );
      }
    })();
  });
  actions.append(editButton, confirmButton);
  review.append(actions);
  panel.prepend(review);
  editButton.focus();
}

async function searchMessages(query: string) {
  if (!activeServer) return;
  setStatus("Searching");
  const request = ++messageRequest;
  try {
    const matches = await call<SearchResult[]>("search_messages", { serverId: activeServer.id, query, limit: 25 });
    if (request !== messageRequest) return;
    const panel = byId<HTMLElement>("main-panel");
    panel.replaceChildren();
    const header = element("header", "channel-header");
    const title = element("div", "channel-title-group");
    title.append(element("p", "eyebrow", activeServer.name), element("h1", "channel-title", `Results for “${query}”`));
    header.append(title, button("Back to channel", "secondary-button", () => activeChannel && void selectChannel(activeChannel)));
    const list = element("section", "message-list search-results");
    if (matches.length === 0) list.append(element("p", "empty-messages", "No messages matched that search."));
    for (const match of matches) {
      const result = element("div", "search-result");
      result.append(element("p", "eyebrow", `# ${match.channelName}`));
      addMessage(result, match);
      list.append(result);
    }
    panel.append(header, list);
    setStatus("Connected");
  } catch (error) {
    if (request !== messageRequest) return;
    showNotice(error instanceof Error ? error.message : "Search could not be completed.", true);
    setStatus("Needs attention", false);
  }
}

function renderFailure(message: string) {
  const panel = byId<HTMLElement>("main-panel");
  panel.replaceChildren();
  const box = element("section", "empty-state error-state");
  box.append(element("p", "eyebrow", "WORKSPACE NEEDS ATTENTION"), element("h1", "", "Could not load SYMDash"), element("p", "muted", message));
  const retry = button("Try again", "primary-button", () => void refreshWorkspace());
  box.append(retry);
  panel.append(box);
}

async function refreshWorkspace() {
  setStatus("Refreshing");
  try {
    const nextProfile = await call<Profile>("get_profile");
    const nextServers = await call<Server[]>("list_servers");
    profile = nextProfile;
    servers = nextServers;
    updateProfile();
    renderServers();
    if (activeServer) {
      const nextServer = servers.find((server) => server.id === activeServer?.id);
      if (nextServer) {
        activeServer = nextServer;
        await selectServer(nextServer);
        return;
      }
    }
    activeServer = null;
    activeChannel = null;
    channels = [];
    renderChannels();
    const panel = byId<HTMLElement>("main-panel");
    panel.replaceChildren();
    if (servers[0]) {
      const box = element("section", "empty-state");
      box.append(element("p", "eyebrow", `WELCOME, ${profile.displayName.toUpperCase()}`), element("h1", "", "Your community is ready"), element("p", "muted", "Choose a space on the left to browse channels and recent conversations."));
      panel.append(box);
      setStatus("Connected");
    } else {
      renderEmptyWorkspace();
      setStatus("Connected");
    }
  } catch (error) {
    setStatus("Needs attention", false);
    const message = error instanceof Error ? error.message : "SYMDash could not load your workspace.";
    renderFailure(message);
  }
}

function renderEmptyWorkspace() {
  const panel = byId<HTMLElement>("main-panel");
  const box = element("section", "empty-state");
  box.append(element("p", "eyebrow", "NO SPACES FOUND"), element("h1", "", "Your SYMDash account is connected"), element("p", "muted", "This account does not have access to a server yet."));
  panel.append(box);
}

async function start() {
  startupStatus.textContent = "Connecting this panel to your SYMDash account…";
  try {
    await app.connect(new PostMessageTransport(window.parent, window.parent));
    workspaceShell();
    startup.remove();
    await refreshWorkspace();
  } catch (error) {
    startupStatus.textContent = error instanceof Error
      ? error.message
      : "ChatGPT could not connect this panel to SYMDash.";
    startup.dataset.startup = "failed";
  }
}

app.setRequestHandler(McpUiResourceTeardownRequestSchema, async () => {
  channelRequest++;
  messageRequest++;
  return {};
});

window.addEventListener("pagehide", () => app.close(), { once: true });
void start();
