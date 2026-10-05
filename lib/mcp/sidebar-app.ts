function escapeAttribute(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export function sidebarAppHtml(issuer: string) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="dark light" />
    <title>SYMDash Workspace</title>
    <style>
      :root { color-scheme: dark; font: 14px/1.4 Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #080b10; color: #e8eff6; }
      * { box-sizing: border-box; }
      html, body { height: 100%; margin: 0; }
      body { overflow: hidden; background: #080b10; }
      .app { display: flex; flex-direction: column; height: 100%; min-height: 320px; }
      .bar { display: flex; align-items: center; justify-content: space-between; min-height: 58px; gap: 16px; padding: 0 20px; border-bottom: 1px solid #ffffff14; background: #0b1017; }
      .brand { display: flex; align-items: center; gap: 11px; min-width: 0; }
      .mark { display: grid; width: 32px; height: 32px; place-items: center; border: 1px solid #73c9ea44; border-radius: 11px; background: linear-gradient(145deg,#15354b,#101720); color: #9be2ff; }
      .mark svg { width: 19px; height: 19px; }
      .wordmark { font-size: 14px; font-weight: 760; letter-spacing: -.025em; }
      .sub { margin-left: 3px; color: #8fa3b5; font-size: 12px; font-weight: 500; }
      .status-wrap { display: flex; align-items: center; gap: 14px; min-width: 0; }
      .status { display: flex; align-items: center; gap: 8px; min-width: 0; color: #aab9c6; font-size: 12px; white-space: nowrap; }
      .dot { width: 7px; height: 7px; flex: 0 0 auto; border-radius: 50%; background: #d7a85c; box-shadow: 0 0 10px #d7a85c66; }
      .dot.connected { background: #72d7a5; box-shadow: 0 0 10px #72d7a566; }
      .icon-button { display: inline-grid; place-items: center; width: 34px; height: 34px; padding: 0; border: 1px solid #ffffff18; border-radius: 10px; background: #ffffff06; color: #d7e1e9; cursor: pointer; }
      .icon-button:hover { border-color: #8ed7f566; background: #8ed7f512; color: #b7ebff; }
      .icon-button:focus-visible, .retry:focus-visible { outline: 2px solid #8ed7f5; outline-offset: 2px; }
      .icon-button svg { width: 16px; height: 16px; }
      .workspace { position: relative; flex: 1; min-height: 0; background: #090d13; }
      iframe { display: block; width: 100%; height: 100%; border: 0; background: #090d13; }
      .veil { position: absolute; inset: 0; display: grid; place-items: center; padding: 24px; background: radial-gradient(ellipse at 35% 0%, #143047 0, #080b10 58%); }
      .veil[hidden] { display: none; }
      .card { width: min(100%, 430px); padding: 28px; border: 1px solid #ffffff14; border-radius: 22px; background: #0e151eee; box-shadow: 0 20px 70px #0008; }
      .eyebrow { color: #9de4ff; font-size: 10px; font-weight: 750; letter-spacing: .18em; text-transform: uppercase; }
      h1 { margin: 12px 0 10px; font-size: clamp(23px, 4vw, 32px); line-height: 1.1; letter-spacing: -.04em; }
      .copy { margin: 0; color: #a9b8c4; font-size: 13px; line-height: 1.7; }
      .retry { min-height: 42px; margin-top: 22px; padding: 0 16px; border: 0; border-radius: 11px; background: #9de4ff; color: #08131c; font-size: 13px; font-weight: 760; cursor: pointer; }
      .retry:hover { background: #c2f0ff; }
      .small { margin-top: 18px; color: #718597; font-size: 11px; line-height: 1.6; }
      @media (max-width: 560px) { .bar { min-height: 52px; padding: 0 12px; } .status { max-width: 150px; overflow: hidden; text-overflow: ellipsis; } .sub { display: none; } }
    </style>
  </head>
  <body>
    <div class="app" id="app" data-issuer="${escapeAttribute(issuer)}">
      <header class="bar">
        <div class="brand">
          <span class="mark" aria-hidden="true"><svg viewBox="0 0 20 20"><ellipse cx="10" cy="10" rx="8.1" ry="3.4" fill="none" stroke="currentColor" stroke-width="1.1" transform="rotate(-28 10 10)" opacity=".8"/><path d="M10 1.9 11.3 8.7 18.1 10l-6.8 1.3L10 18.1l-1.3-6.8L1.9 10l6.8-1.3L10 1.9Z" fill="currentColor"/></svg></span>
          <span class="wordmark">SYMDash<span class="sub">Workspace</span></span>
        </div>
        <div class="status-wrap">
          <div class="status" role="status" aria-live="polite"><span class="dot" id="status-dot" aria-hidden="true"></span><span id="status-text">Connecting securely…</span></div>
          <button class="icon-button" id="refresh" type="button" aria-label="Reload workspace" title="Reload workspace"><svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M16.4 8A6.7 6.7 0 0 0 4.1 6.1L2.9 7.5M3.2 4.2v3.6h3.6m-3.2 4.2a6.7 6.7 0 0 0 12.3 1.9l1.2-1.4m-.3 3.3v-3.6h-3.6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        </div>
      </header>
      <main class="workspace">
        <iframe id="workspace-frame" title="Full SYMDash workspace" allow="microphone; clipboard-write" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals" hidden></iframe>
        <section class="veil" id="veil" aria-labelledby="veil-title">
          <div class="card">
            <p class="eyebrow">Your community workspace</p>
            <h1 id="veil-title">Opening SYMDash</h1>
            <p class="copy" id="veil-copy">Connecting your ChatGPT app to the SYMDash workspace you already use.</p>
            <button class="retry" id="retry" type="button" hidden>Reconnect SYMDash</button>
            <p class="small" id="veil-foot">Creating a secure workspace session.</p>
          </div>
        </section>
      </main>
    </div>
    <script src="${escapeAttribute(issuer)}/symdash-mcp-app.js" defer></script>
  </body>
</html>`;
}
