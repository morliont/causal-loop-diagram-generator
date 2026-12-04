import { SERVER_VERSION } from "./version";

/**
 * The in-chat diagram view (spec §7.4): one self-contained MCP Apps page that hosts render in a
 * sandboxed iframe with each tool result. Protocol: MCP Apps 2026-01-26
 * (@modelcontextprotocol/ext-apps). The script is hand-written so the page loads nothing from
 * outside: it does the ui/initialize handshake, renders ui/notifications/tool-result, asks the
 * host to open the link with ui/open-link and reports its height with
 * ui/notifications/size-changed.
 *
 * User text (title, loop names) goes in through textContent only. The picture is the SVG from
 * our own renderer (src/export/svg.ts escapes every piece of user text); the script still parses
 * it as XML and drops scripts, foreign content, event handlers and outside references before
 * inserting it, so a forged result cannot run code in the view.
 */
export const VIEW_URI = "ui://loops/diagram.html";

/** Asks the host for no network origins at all (spec §7.4). */
export const VIEW_CSP = { connectDomains: [], resourceDomains: [] };

const PROTOCOL_VERSION = "2026-01-26";

const STYLE = `
:root { color-scheme: light; --fg: #1f2328; --muted: #59636e; --line: #d0d7de;
  --accent: #0969da; --accent-fg: #ffffff; }
:root[data-theme="dark"] { color-scheme: dark; --fg: #e6edf3; --muted: #9198a1; --line: #3d444d;
  --accent: #4493f8; --accent-fg: #0d1117; }
* { box-sizing: border-box; }
html, body { margin: 0; background: transparent; }
body { font: 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--fg); }
main { padding: 12px; }
.linktext { margin: 8px 0 0; overflow-wrap: anywhere; user-select: all; }
.card { background: #ffffff; border: 1px solid var(--line); border-radius: 8px; padding: 8px;
  overflow: auto; }
.card svg { display: block; max-width: 100%; height: auto; margin: 0 auto; }
ul { list-style: none; margin: 10px 0; padding: 0; }
li { padding: 2px 0; overflow-wrap: anywhere; }
li .label { font-weight: 600; }
li .type { color: var(--muted); }
.status { color: var(--muted); margin: 0; }
.button { display: inline-block; padding: 6px 14px; border-radius: 6px; background: var(--accent);
  color: var(--accent-fg); font-weight: 600; text-decoration: none; }
.button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
[hidden] { display: none !important; }
`;

// Plain ES2017, no template literals: this source is itself inside one.
const SCRIPT = `
(function () {
  "use strict";
  var host = window.parent;
  var nextId = 1;
  var pending = {};
  var canOpenLinks = false;
  var lastHeight = -1;
  var el = function (id) { return document.getElementById(id); };

  function send(message) { host.postMessage(message, "*"); }
  function notify(method, params) {
    send({ jsonrpc: "2.0", method: method, params: params || {} });
  }
  function request(method, params, timeoutMs) {
    var id = nextId++;
    send({ jsonrpc: "2.0", id: id, method: method, params: params });
    return new Promise(function (resolve, reject) {
      pending[id] = { resolve: resolve, reject: reject };
      if (timeoutMs) {
        setTimeout(function () {
          if (!pending[id]) return;
          delete pending[id];
          reject(new Error("timeout"));
        }, timeoutMs);
      }
    });
  }

  function reportSize() {
    var root = document.documentElement;
    var before = root.style.height;
    root.style.height = "max-content";
    var height = Math.ceil(root.getBoundingClientRect().height);
    root.style.height = before;
    if (height !== lastHeight) {
      lastHeight = height;
      notify("ui/notifications/size-changed", { height: height });
    }
  }

  function applyContext(context) {
    if (context && (context.theme === "light" || context.theme === "dark")) {
      document.documentElement.setAttribute("data-theme", context.theme);
    }
  }

  function status(text) {
    el("status").textContent = text;
    el("status").hidden = false;
    el("view").hidden = true;
  }

  var BANNED = { script: 1, foreignObject: 1, iframe: 1, image: 1, use: 1, a: 1, style: 1 };

  // Defence in depth: the SVG comes from our renderer, but only shapes and text get through.
  function cleanSvg(markup) {
    if (typeof markup !== "string" || markup === "") return null;
    var doc = new DOMParser().parseFromString(markup, "image/svg+xml");
    var root = doc.documentElement;
    if (!(root instanceof SVGSVGElement)) return null;
    var all = [root].concat(Array.prototype.slice.call(root.getElementsByTagName("*")));
    for (var i = 0; i < all.length; i++) {
      var node = all[i];
      if (!(node instanceof SVGElement) || BANNED[node.localName]) {
        if (node.parentNode) node.parentNode.removeChild(node);
        continue;
      }
      var attrs = Array.prototype.slice.call(node.attributes);
      for (var j = 0; j < attrs.length; j++) {
        var name = attrs[j].name.toLowerCase();
        var value = attrs[j].value;
        var outside = name.indexOf("href") !== -1 && value.charAt(0) !== "#";
        if (name.indexOf("on") === 0 || outside || /url\\(\\s*['"]?[^#'"\\s]/i.test(value)) {
          node.removeAttribute(attrs[j].name);
        }
      }
    }
    return document.importNode(root, true);
  }

  function safeLink(link) {
    if (typeof link !== "string") return null;
    try {
      var url = new URL(link);
      var local = url.protocol === "http:" && url.hostname === "localhost";
      return url.protocol === "https:" || local ? url.href : null;
    } catch (e) {
      return null;
    }
  }

  function render(result) {
    var data = result && result.structuredContent;
    if (result && result.isError) {
      var text = result.content && result.content[0] && result.content[0].text;
      status(typeof text === "string" ? text : "This result has no diagram to show.");
      return;
    }
    if (!data || typeof data !== "object") {
      status("This result has no diagram to show.");
      return;
    }
    var title = typeof data.title === "string" ? data.title : "";

    var picture = el("picture");
    picture.textContent = "";
    var svg = cleanSvg(data.svg);
    if (svg) {
      svg.setAttribute("role", "img");
      svg.setAttribute("aria-label", "Causal loop diagram: " + title);
      picture.appendChild(svg);
    } else {
      picture.textContent = "The picture could not be shown.";
    }

    var list = el("loops");
    list.textContent = "";
    var loops = Array.isArray(data.loops) ? data.loops : [];
    for (var i = 0; i < loops.length; i++) {
      var loop = loops[i] || {};
      var item = document.createElement("li");
      var label = document.createElement("span");
      label.className = "label";
      label.textContent = String(loop.label || "") + " \\u27F3 ";
      item.appendChild(label);
      if (typeof loop.name === "string" && loop.name) {
        item.appendChild(document.createTextNode(loop.name + " \\u00B7 "));
      }
      var type = document.createElement("span");
      type.className = "type";
      type.textContent = loop.type === "R" ? "reinforcing" : "balancing";
      item.appendChild(type);
      list.appendChild(item);
    }
    list.hidden = loops.length === 0;

    var open = el("open");
    var link = safeLink(data.link);
    if (link) open.setAttribute("href", link);
    else open.removeAttribute("href");
    open.hidden = !link;
    el("linkText").hidden = true;

    el("status").hidden = true;
    el("view").hidden = false;
    reportSize();
  }

  // Ask the host to open the link; if it fails or stays silent, show the URL as text.
  el("open").addEventListener("click", function (event) {
    var link = el("open").getAttribute("href");
    if (!link || !canOpenLinks) return;
    event.preventDefault();
    function fallback() {
      window.open(link, "_blank", "noopener");
      el("linkText").textContent = link;
      el("linkText").hidden = false;
      reportSize();
    }
    // A host that never answers gets 3 s, then the URL is shown as text to copy.
    request("ui/open-link", { url: link }, 3000).then(
      function (result) { if (result && result.isError) fallback(); },
      fallback
    );
  });

  window.addEventListener("message", function (event) {
    if (event.source !== host) return;
    var msg = event.data;
    if (!msg || msg.jsonrpc !== "2.0") return;
    if (msg.method === undefined && msg.id !== undefined) {
      var waiter = pending[msg.id];
      if (!waiter) return;
      delete pending[msg.id];
      if (msg.error) waiter.reject(msg.error);
      else waiter.resolve(msg.result);
      return;
    }
    if (msg.method === "ui/notifications/tool-result") render(msg.params);
    else if (msg.method === "ui/notifications/host-context-changed") applyContext(msg.params);
    else if (msg.method === "ui/notifications/tool-cancelled") status("The tool call was cancelled.");
    if (msg.id === undefined) return;
    // Requests from the host: answer the ones we know, refuse the rest.
    if (msg.method === "ui/resource-teardown" || msg.method === "ping") {
      send({ jsonrpc: "2.0", id: msg.id, result: {} });
    } else {
      send({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "Method not found" } });
    }
  });

  if (typeof ResizeObserver === "function") {
    new ResizeObserver(reportSize).observe(document.body);
  }

  request("ui/initialize", {
    appInfo: { name: "loops-diagram", version: "${SERVER_VERSION}" },
    appCapabilities: {},
    protocolVersion: "${PROTOCOL_VERSION}"
  }).then(function (result) {
    canOpenLinks = !!(result && result.hostCapabilities && result.hostCapabilities.openLinks);
    applyContext(result && result.hostContext);
    notify("ui/notifications/initialized");
    lastHeight = -1; // a size sent before the handshake may have been dropped: send it again
    reportSize();
  }, function () {
    status("This chat app could not start the diagram view. Use the link in the reply instead.");
  });
})();
`;

const HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Loops diagram</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<p id="status" class="status">Loading the diagram…</p>
<section id="view" hidden>
<div id="picture" class="card"></div>
<ul id="loops"></ul>
<a id="open" class="button" target="_blank" rel="noopener noreferrer">Open and edit</a>
<p id="linkText" class="linktext" hidden></p>
</section>
</main>
<script>${SCRIPT}</script>
</body>
</html>
`;

/** The page served at VIEW_URI. */
export function viewHtml(): string {
  return HTML;
}
