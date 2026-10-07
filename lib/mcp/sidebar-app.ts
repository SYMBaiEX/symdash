function escapeAttribute(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export function sidebarAppHtml(issuer: string) {
  const safeIssuer = escapeAttribute(issuer);
  return [
    "<!doctype html>",
    "<html lang='en'><head>",
    "<meta charset='utf-8'>",
    "<meta name='viewport' content='width=device-width,initial-scale=1,viewport-fit=cover'>",
    "<meta name='color-scheme' content='dark light'>",
    "<meta http-equiv='Content-Security-Policy' content=\"default-src 'none'; script-src " +
      safeIssuer +
      "; style-src 'unsafe-inline'; img-src data: " +
      safeIssuer +
      "; frame-src " +
      safeIssuer +
      "; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'\">",
    "<title>SYMDash</title>",
    "<style>",
    ":root{color-scheme:dark;font:14px/1.45 Inter,ui-sans-serif,system-ui,-apple-system,sans-serif;background:#080b10;color:#e8eff6}",
    "*{box-sizing:border-box}",
    "html,body,#workspace-mount{width:100%;height:100%;min-height:100%;margin:0;overflow:hidden}",
    "#workspace-mount{position:relative;background:#080b10}",
    "#symdash-site-frame{position:absolute;inset:0;width:100%;height:100%;border:0;background:#080b10;opacity:0;transition:opacity .18s ease}",
    "#symdash-site-frame.ready{opacity:1}",
    "#app-status{position:absolute;inset:0;z-index:1;display:grid;place-items:center;padding:24px;background:#080b10;color:#e8eff6}",
    "#app-status[hidden]{display:none}",
    ".status-card{width:min(100%,430px);padding:28px;border:1px solid #ffffff18;border-radius:20px;background:radial-gradient(ellipse at 15% 0%,#1b4053,#101720 58%);box-shadow:0 22px 80px #0008}",
    ".eyebrow{margin:0 0 10px;color:#9de4ff;font-size:10px;font-weight:760;letter-spacing:.16em;text-transform:uppercase}",
    "h1{margin:0;font-size:23px;letter-spacing:-.035em}",
    ".detail{margin:10px 0 0;color:#a6b5c1;line-height:1.65}",
    ".actions{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-top:20px}",
    "button,.browser-link{min-height:40px;padding:0 14px;border:1px solid #ffffff20;border-radius:10px;background:#ffffff08;color:#e8eff6;font:inherit;font-size:12px;font-weight:700;text-decoration:none;cursor:pointer}",
    "button:hover,.browser-link:hover{border-color:#8ed7f566;background:#8ed7f512}",
    "button[hidden]{display:none}",
    ":focus-visible{outline:2px solid #8ed7f5;outline-offset:3px}",
    "@media(prefers-reduced-motion:reduce){#symdash-site-frame{transition:none}}",
    "</style></head><body>",
    "<div id='workspace-mount' data-site-origin='" + safeIssuer + "'>",
    "<iframe id='symdash-site-frame' title='SYMDash website' referrerpolicy='no-referrer' allow='microphone; camera; clipboard-read; clipboard-write; fullscreen'></iframe>",
    "<section id='app-status' role='status' aria-live='polite'>",
    "<div class='status-card'>",
    "<p class='eyebrow'>SYMDASH IN CHATGPT</p>",
    "<h1 id='status-title'>Opening SYMDash…</h1>",
    "<p id='status-detail' class='detail'>Starting the live SYMDash website in a secure, temporary session.</p>",
    "<div class='actions'>",
    "<button id='retry' type='button' hidden>Try again</button>",
    "<a class='browser-link' href='" + safeIssuer + "/command-center' target='_blank' rel='noopener noreferrer'>Open in browser</a>",
    "</div></div></section></div>",
    "<script defer src='" + safeIssuer + "/api/mcp/assets/current/app.js'></script>",
    "</body></html>",
  ].join("");
}
