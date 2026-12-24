// Shared look and bridge for the Regression Review MCP App View. Only the host's
// SEP-1865 style variables are used, so the Views follow the app theme.

export const MCP_APP_MIME_TYPE = "text/html;profile=mcp-app";

export const UI_BASE_CSS = `
  :root {
    --bg: var(--color-background-primary, #ffffff);
    --bg2: var(--color-background-secondary, #f6f8fa);
    --bg3: var(--color-background-tertiary, #eff2f5);
    --fg: var(--color-text-primary, #1f2328);
    --fg2: var(--color-text-secondary, #59636e);
    --bd: var(--color-border-primary, #d1d9e0);
    --bd2: var(--color-border-secondary, rgba(209, 217, 224, 0.6));
    --info: var(--color-text-info, #0969da);
    --info-bg: var(--color-background-info, rgba(9, 105, 218, 0.1));
    --ok: var(--color-text-success, #1a7f37);
    --ok-bg: var(--color-background-success, rgba(26, 127, 55, 0.12));
    --warn: var(--color-text-warning, #9a6700);
    --warn-bg: var(--color-background-warning, rgba(154, 103, 0, 0.12));
    --danger: var(--color-text-danger, #d1242f);
    --danger-bg: var(--color-background-danger, rgba(209, 36, 47, 0.1));
    --ring: var(--color-ring-primary, #0969da);
    --r-sm: var(--border-radius-sm, 6px);
    --r-md: var(--border-radius-md, 8px);
    --sans: var(--font-sans, -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif);
    --mono: var(--font-mono, ui-monospace, SFMono-Regular, "SF Mono", Menlo, monospace);
    color-scheme: light dark;
  }
  html[data-theme="dark"] {
    --bg: var(--color-background-primary, #0d1117);
    --bg2: var(--color-background-secondary, #151b23);
    --bg3: var(--color-background-tertiary, rgba(101, 108, 118, 0.2));
    --fg: var(--color-text-primary, #f0f6fc);
    --fg2: var(--color-text-secondary, #9198a1);
    --bd: var(--color-border-primary, rgba(61, 68, 77, 0.6));
    --bd2: var(--color-border-secondary, rgba(61, 68, 77, 0.3));
    --info: var(--color-text-info, #4493f8);
    --info-bg: var(--color-background-info, rgba(56, 139, 253, 0.1));
    --ok: var(--color-text-success, #3fb950);
    --ok-bg: var(--color-background-success, rgba(46, 160, 67, 0.15));
    --warn: var(--color-text-warning, #d29922);
    --warn-bg: var(--color-background-warning, rgba(187, 128, 9, 0.15));
    --danger: var(--color-text-danger, #f85149);
    --danger-bg: var(--color-background-danger, rgba(248, 81, 73, 0.15));
    --ring: var(--color-ring-primary, #1f6feb);
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    /* The host sizes the frame to the content, so a scrollbar only flashes
       while a new height is in flight. */
    overflow: hidden;
    scrollbar-width: none;
    background: transparent;
    color: var(--fg);
    font: 13px/20px var(--sans);
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
  }
  ::-webkit-scrollbar { display: none; }
  button { font: inherit; color: inherit; }
  :focus-visible { outline: 2px solid var(--ring); outline-offset: -2px; }
  .card { border: 1px solid var(--bd); border-radius: var(--r-md); background: var(--bg2); overflow: hidden; }
  .row { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .grow { flex: 1; min-width: 0; }
  .muted { color: var(--fg2); }
  .small { font-size: 12px; line-height: 18px; }
  .sb { font-weight: 600; }
  .num { font-variant-numeric: tabular-nums; }
  .ellipsis { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .btn {
    height: 28px; padding: 0 12px; border-radius: var(--r-sm);
    border: 1px solid var(--bd); background: var(--bg3); color: var(--fg);
    font-weight: 500; display: inline-flex; align-items: center; gap: 6px; flex: none;
  }
  .btn:hover:not(:disabled) { background: var(--bg); }
  .btn:disabled { opacity: 0.5; }
  .btn.sm { height: 24px; padding: 0 8px; font-size: 12px; }
  .btn.pri { background: #1f883d; border-color: rgba(31, 35, 40, 0.15); color: #ffffff; }
  .btn.pri:hover:not(:disabled) { background: #1c8139; }
  html[data-theme="dark"] .btn.pri { background: #238636; border-color: rgba(240, 246, 252, 0.1); }
  html[data-theme="dark"] .btn.pri:hover:not(:disabled) { background: #29903b; }
  .btn.inv { background: transparent; border-color: transparent; color: var(--fg2); }
  .btn.inv:hover:not(:disabled) { background: var(--bg3); color: var(--fg); }
  .chk { width: 16px; height: 16px; border-radius: 50%; display: inline-grid; place-items: center; flex: none; border: 1px solid var(--bd); }
  .chk.ok { background: var(--ok); border-color: var(--ok); }
  .chk.ok::after { content: ""; width: 7px; height: 4px; border: 2px solid var(--bg); border-top: 0; border-right: 0; transform: rotate(-45deg) translate(1px, -1px); }
  .chk.warn { background: var(--warn); border-color: var(--warn); }
  .chk.warn::after { content: ""; width: 2px; height: 7px; background: var(--bg); border-radius: 1px; }
  .chk.bad { background: var(--danger); border-color: var(--danger); }
  .chk.bad::after { content: "\\00d7"; color: var(--bg); font: 700 13px/1 var(--sans); }
  .lbl { font-size: 11px; line-height: 16px; padding: 0 6px; border-radius: 999px; display: inline-flex; align-items: center; flex: none; border: 1px solid var(--bd); color: var(--fg2); }
  .lbl.ok { color: var(--ok); background: var(--ok-bg); border-color: transparent; }
  .lbl.warn { color: var(--warn); background: var(--warn-bg); border-color: transparent; }
  .lbl.bad { color: var(--danger); background: var(--danger-bg); border-color: transparent; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  @media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
`;

// Minimal View-side MCP App bridge: JSON-RPC over postMessage, host theme,
// height reporting and a small element builder. Inlined into each View.
export const UI_BRIDGE_JS = `
  const pending = new Map();
  let nextId = 1;
  const send = (msg) => window.parent.postMessage(msg, "*");
  const request = (method, params) =>
    new Promise((resolve, reject) => {
      const id = "rr-" + nextId++;
      pending.set(id, { resolve, reject });
      send({ jsonrpc: "2.0", id, method, params });
    });
  const notify = (method, params) => send({ jsonrpc: "2.0", method, params });
  const handlers = {};

  let lastHeight = 0;
  function reportSize() {
    const root = document.getElementById("root");
    const height = Math.ceil(root ? root.getBoundingClientRect().height : 48);
    if (height === lastHeight) return;
    lastHeight = height;
    notify("ui/notifications/size-changed", { height: Math.max(40, height) });
  }

  function applyHostContext(ctx) {
    if (!ctx || typeof ctx !== "object") return;
    if (ctx.theme === "dark" || ctx.theme === "light") {
      document.documentElement.dataset.theme = ctx.theme;
    }
    const vars = ctx.styles && ctx.styles.variables;
    if (vars && typeof vars === "object") {
      for (const [key, val] of Object.entries(vars)) {
        if (typeof val === "string") document.documentElement.style.setProperty(key, val);
      }
    }
  }

  function el(tag, attrs, children) {
    const svg = tag === "svg" || tag === "path";
    const node = svg
      ? document.createElementNS("http://www.w3.org/2000/svg", tag)
      : document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === null || v === undefined || v === false) continue;
        if (k === "class") node.setAttribute("class", v);
        else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
        else node.setAttribute(k, String(v));
      }
    }
    for (const c of children || []) {
      if (c === null || c === undefined || c === false) continue;
      node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    }
    return node;
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window.parent) return;
    const msg = event.data;
    if (!msg || msg.jsonrpc !== "2.0") return;
    if (msg.method === undefined && msg.id !== undefined) {
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.error) entry.reject(msg.error);
      else entry.resolve(msg.result);
      return;
    }
    if (msg.method === "ui/notifications/host-context-changed") applyHostContext(msg.params);
    const handler = handlers[msg.method];
    if (handler) handler(msg.params || {});
    if (msg.id !== undefined) send({ jsonrpc: "2.0", id: msg.id, result: {} });
  });

  function boot(appName, onReady) {
    if (typeof ResizeObserver === "function") {
      new ResizeObserver(() => reportSize()).observe(document.getElementById("root"));
    }
    request("ui/initialize", {
      protocolVersion: "2026-01-26",
      appInfo: { name: appName, version: "0.1.0" },
      appCapabilities: { availableDisplayModes: ["inline"] },
    }).then((result) => {
      applyHostContext(result && result.hostContext);
      notify("ui/notifications/initialized", {});
      onReady();
      requestAnimationFrame(reportSize);
    });
  }
`;
