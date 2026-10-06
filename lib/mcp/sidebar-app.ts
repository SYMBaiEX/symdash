function escapeAttribute(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export function sidebarAppHtml(issuer: string) {
  const safeIssuer = escapeAttribute(issuer);
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="color-scheme" content="dark light" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' ${safeIssuer}; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; frame-src 'none'; base-uri 'none'" />
    <title>SYMDash Community</title>
    <style>
      :root { color-scheme: dark; font: 14px/1.45 Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #080b10; color: #e8eff6; }
      * { box-sizing: border-box; }
      html, body { width: 100%; min-width: 0; height: 100%; min-height: 100%; margin: 0; }
      body { overflow: hidden; background: #080b10; }
      button, input, textarea { font: inherit; }
      button { color: inherit; }
      .startup { display: grid; min-height: min(75vh, 460px); place-items: center; padding: 28px; }
      .startup-card { width: min(100%, 440px); padding: 28px; border: 1px solid #ffffff16; border-radius: 20px; background: radial-gradient(ellipse at 15% 0%, #1b4053, #101720 58%); box-shadow: 0 22px 80px #0008; }
      .startup-mark, .brand-mark { display: grid; place-items: center; width: 34px; height: 34px; border: 1px solid #7cd7f055; border-radius: 11px; background: linear-gradient(145deg,#15354b,#101720); color: #a5e7ff; font-size: 17px; font-weight: 800; }
      .startup h1 { margin: 20px 0 8px; font-size: 22px; letter-spacing: -.035em; }
      .startup p { color: #a6b5c1; line-height: 1.65; }
      .startup a { color: #9de4ff; }
      .workspace-app { display: flex; width: 100%; height: 100dvh; min-height: 320px; flex-direction: column; background: #080b10; }
      .topbar { display: flex; min-height: 58px; align-items: center; justify-content: space-between; gap: 12px; padding: 0 20px; border-bottom: 1px solid #ffffff12; background: #0b1017; }
      .brand, .topbar-actions { display: flex; min-width: 0; align-items: center; gap: 11px; }
      .brand { font-size: 14px; font-weight: 760; letter-spacing: -.025em; }
      .brand-mark { width: 30px; height: 30px; font-size: 14px; }
      .brand-subtitle { padding-left: 2px; color: #8296a8; font-size: 12px; font-weight: 500; }
      .topbar-actions { gap: 14px; }
      .connection-status { overflow: hidden; max-width: 230px; color: #aab9c6; font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
      .connection-status::before { display: inline-block; width: 7px; height: 7px; margin-right: 8px; border-radius: 50%; background: #72d7a5; box-shadow: 0 0 10px #72d7a566; content: ""; }
      .connection-status.offline::before { background: #d7a85c; box-shadow: 0 0 10px #d7a85c66; }
      .profile-name { overflow: hidden; max-width: 190px; color: #c4d0da; font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
      .icon-button { display: inline-grid; flex: 0 0 auto; width: 34px; height: 34px; place-items: center; border: 1px solid #ffffff18; border-radius: 10px; background: #ffffff06; color: #d7e1e9; cursor: pointer; font-size: 20px; }
      .workspace-layout { display: grid; flex: 1; min-height: 0; grid-template-columns: minmax(190px, 245px) minmax(0, 1fr); }
      .sidebar { display: flex; min-height: 0; flex-direction: column; overflow: auto; padding: 20px 12px 12px; border-right: 1px solid #ffffff12; background: #0a0e14; }
      .side-heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 0 8px; color: #72879a; font-size: 10px; font-weight: 760; letter-spacing: .14em; }
      .count { color: #9bb0c0; font-variant-numeric: tabular-nums; }
      .server-list, .channel-list { display: grid; gap: 4px; margin-top: 10px; }
      .server-item, .channel-item { display: flex; width: 100%; min-height: 40px; align-items: center; gap: 10px; padding: 6px 9px; border: 1px solid transparent; border-radius: 10px; background: transparent; color: #b3c0cb; cursor: pointer; text-align: left; }
      .server-item:hover, .channel-item:hover { background: #ffffff08; color: #edf5fa; }
      .server-item.active, .channel-item.active { border-color: #67c6e62b; background: #14304788; color: #c5efff; }
      .server-glyph { display: grid; width: 25px; height: 25px; flex: 0 0 auto; place-items: center; border: 1px solid #ffffff1c; border-radius: 8px; background: #151d27; color: #a5e7ff; font-size: 11px; font-weight: 800; }
      .channel-hash { width: 17px; color: #71889c; font-size: 16px; text-align: center; }
      .channel-section { margin-top: 25px; }
      .channel-section[hidden] { display: none; }
      .channel-item { min-height: 34px; padding-left: 11px; font-size: 13px; }
      .sidebar-empty { padding: 0 8px; color: #8294a3; font-size: 12px; line-height: 1.6; }
      .sidebar-footer { display: flex; align-items: center; gap: 8px; margin-top: auto; padding: 18px 8px 4px; color: #687e90; font-size: 11px; }
      .online-dot { width: 7px; height: 7px; border-radius: 50%; background: #72d7a5; }
      .main-panel { display: flex; min-width: 0; min-height: 0; flex-direction: column; overflow: auto; padding: clamp(18px, 4vw, 44px); background: radial-gradient(ellipse at 50% -20%, #122637 0, #080b10 58%); }
      .welcome, .empty-state { display: grid; width: min(100%, 760px); margin: auto; align-content: center; justify-items: start; }
      .welcome-orbit { display: grid; width: 58px; height: 58px; place-items: center; margin-bottom: 24px; border: 1px solid #73c9ea44; border-radius: 19px; background: linear-gradient(145deg,#15354b,#101720); color: #a5e7ff; font-size: 28px; }
      .eyebrow { margin: 0 0 8px; color: #9de4ff; font-size: 10px; font-weight: 760; letter-spacing: .16em; text-transform: uppercase; }
      h1, h2, p { overflow-wrap: anywhere; }
      .welcome h1, .empty-state h1 { margin: 0; font-size: clamp(26px, 4vw, 38px); line-height: 1.12; letter-spacing: -.045em; }
      .muted { color: #96a8b7; line-height: 1.6; }
      .notice { margin: 14px 0; padding: 11px 14px; border: 1px solid #72d7a544; border-radius: 11px; background: #16312277; color: #b7f2d0; font-size: 12px; }
      .notice-error { border-color: #e18a744c; background: #3e201a88; color: #ffd2c6; }
      .channel-header { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; padding-bottom: 22px; border-bottom: 1px solid #ffffff14; }
      .channel-title-group { min-width: 0; }
      .channel-title { margin: 0; font-size: clamp(22px, 3vw, 30px); letter-spacing: -.04em; }
      .channel-topic { margin: 7px 0 0; font-size: 12px; }
      .search-form { display: flex; width: min(100%, 320px); gap: 8px; }
      .search-input, .composer-input { width: 100%; border: 1px solid #ffffff1a; border-radius: 10px; outline: none; background: #0c121a; color: #e8eff6; }
      .search-input { min-width: 100px; height: 38px; padding: 0 11px; font-size: 12px; }
      .search-input:focus, .composer-input:focus { border-color: #69c8e777; box-shadow: 0 0 0 3px #69c8e71c; }
      .message-list { display: grid; align-content: start; gap: 12px; overflow: auto; flex: 1; min-height: 140px; padding: 22px 2px; }
      .message-card { max-width: 780px; padding: 13px 15px; border: 1px solid #ffffff10; border-radius: 13px; background: #101720b8; }
      .message-meta { display: flex; flex-wrap: wrap; align-items: baseline; gap: 9px; }
      .message-author { color: #dce8f0; font-size: 12px; }
      .message-time { color: #718496; font-size: 10px; }
      .message-content { margin: 8px 0 0; color: #bfccd6; font-size: 13px; line-height: 1.65; white-space: pre-wrap; }
      .empty-messages { align-self: center; margin: auto; color: #8294a3; text-align: center; }
      .composer { width: 100%; max-width: 820px; margin: 0 auto; padding: 12px; border: 1px solid #ffffff16; border-radius: 14px; background: #0d131b; }
      .composer-input { display: block; min-height: 72px; resize: vertical; padding: 10px 11px; }
      .composer-footer, .review-actions { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-top: 10px; }
      .composer-footer .muted { font-size: 10px; }
      .primary-button, .secondary-button { min-height: 36px; padding: 0 13px; border: 1px solid transparent; border-radius: 9px; cursor: pointer; font-size: 12px; font-weight: 700; }
      .primary-button { background: #9de4ff; color: #08131c; }
      .primary-button:hover { background: #c2f0ff; }
      .primary-button:disabled { cursor: wait; opacity: .65; }
      .secondary-button { border-color: #ffffff1a; background: #ffffff08; color: #c8d6e0; }
      .secondary-button:hover { border-color: #8ed7f566; background: #8ed7f512; }
      .review-card { margin: 0 0 18px; padding: 16px; border: 1px solid #72c8e544; border-radius: 13px; background: #102436cc; }
      .review-card h2 { margin: 0; font-size: 15px; }
      .review-content { margin: 12px 0 0; padding: 12px; border-left: 2px solid #8ed7f5; border-radius: 0 8px 8px 0; background: #080f17aa; color: #d4e3ed; white-space: pre-wrap; }
      .search-results { flex: initial; }
      .search-result { display: grid; gap: 4px; }
      button:focus-visible, a:focus-visible, input:focus-visible, textarea:focus-visible { outline: 2px solid #8ed7f5; outline-offset: 2px; }
      @media (max-width: 680px) {
        .topbar { min-height: 52px; padding: 0 12px; }
        .brand-subtitle, .profile-name { display: none; }
        .workspace-layout { grid-template-columns: minmax(122px, 36%) minmax(0, 1fr); }
        .sidebar { padding: 15px 7px 9px; }
        .main-panel { padding: 18px 13px; }
        .channel-header { align-items: stretch; flex-direction: column; }
        .search-form { width: 100%; }
        .composer-footer { align-items: flex-end; }
        .composer-footer .muted { max-width: 54%; }
      }
      @media (prefers-reduced-motion: no-preference) {
        .workspace-app { animation: appear .22s ease-out both; }
        @keyframes appear { from { opacity: .25; transform: translateY(4px); } to { opacity: 1; transform: none; } }
      }
    </style>
  </head>
  <body>
    <section class="startup" id="startup" aria-labelledby="startup-title">
      <div class="startup-card">
        <span class="startup-mark" aria-hidden="true">S</span>
        <h1 id="startup-title">SYMDash Community</h1>
        <p id="startup-status" role="status" aria-live="polite">Opening your workspace…</p>
        <a href="${safeIssuer}/command-center" target="_blank" rel="noopener noreferrer">Open SYMDash in your browser</a>
      </div>
    </section>
    <div id="workspace-mount"></div>
    <script>
      (() => {
        const mount = document.getElementById("workspace-mount");
        const startup = document.getElementById("startup");
        const status = document.getElementById("startup-status");
        if (!mount || !startup || !status) return;
        let finished = false;
        const cleanup = () => {
          clearTimeout(timer);
          observer.disconnect();
          window.removeEventListener("error", fail, true);
          window.removeEventListener("unhandledrejection", fail);
        };
        const rendered = () => {
          if (mount.childElementCount === 0) return false;
          finished = true;
          cleanup();
          startup.remove();
          return true;
        };
        const fail = () => {
          if (finished || rendered()) return;
          clearTimeout(timer);
          status.textContent = "The SYMDash panel could not start. Reopen it, or open SYMDash in your browser.";
          startup.dataset.startup = "failed";
        };
        const observer = new MutationObserver(rendered);
        observer.observe(mount, { childList: true });
        const timer = setTimeout(fail, 10000);
        window.addEventListener("error", fail, true);
        window.addEventListener("unhandledrejection", fail);
        rendered();
      })();
    </script>
    <script defer src="${safeIssuer}/api/mcp/assets/current/app.js"></script>
  </body>
</html>`;
}
