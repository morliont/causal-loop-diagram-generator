import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { viewHtml } from "./view";

/** A just-enough fake DOM: the view script only touches ids, text, attributes and listeners. */
class El {
  hidden = false;
  textContent = "";
  className = "";
  attrs = new Map<string, string>();
  listeners: Record<string, (e: unknown) => void> = {};
  children: El[] = [];
  setAttribute(k: string, v: string) {
    this.attrs.set(k, v);
  }
  getAttribute(k: string) {
    return this.attrs.get(k) ?? null;
  }
  removeAttribute(k: string) {
    this.attrs.delete(k);
  }
  addEventListener(t: string, f: (e: unknown) => void) {
    this.listeners[t] = f;
  }
  appendChild(c: El) {
    this.children.push(c);
    return c;
  }
  getBoundingClientRect() {
    return { height: 120 };
  }
  style = { height: "" };
}

const IDS = ["status", "view", "picture", "loops", "open", "linkText"];

function boot() {
  const els = Object.fromEntries(IDS.map((id) => [id, new El()])) as Record<string, El>;
  const root = new El();
  const sent: { method?: string; id?: number; params?: Record<string, unknown> }[] = [];
  const parent = { postMessage: (m: (typeof sent)[number]) => sent.push(m) };
  let onMessage: (e: unknown) => void = () => {};
  const opened: string[] = [];
  const window = {
    parent,
    addEventListener: (_: string, f: (e: unknown) => void) => (onMessage = f),
    open: (u: string) => opened.push(u),
  };
  const document = {
    getElementById: (id: string) => els[id],
    createElement: () => new El(),
    createTextNode: (t: string) => Object.assign(new El(), { textContent: t }),
    documentElement: root,
    body: new El(),
  };
  const html = viewHtml();
  const script = html.slice(html.indexOf("<script>") + 8, html.indexOf("</script>"));
  runInNewContext(script, { window, document, URL, setTimeout, clearTimeout, Promise });
  const fromHost = (m: object) => onMessage({ source: parent, data: { jsonrpc: "2.0", ...m } });
  const initialize = (hostCapabilities: object = { openLinks: {} }) =>
    fromHost({
      id: sent.find((s) => s.method === "ui/initialize")!.id,
      result: { hostCapabilities },
    });
  const toolResult = (result: object) =>
    fromHost({ method: "ui/notifications/tool-result", params: result });
  return { els, sent, opened, root, initialize, toolResult, fromHost };
}

const data = (over: object = {}) => ({
  structuredContent: {
    title: "T",
    svg: "",
    loops: [],
    link: "https://loops.example.com/d/x",
    ...over,
  },
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("view script", () => {
  it("opens only https links, or http on localhost", () => {
    const cases: [string, boolean][] = [
      ["https://loops.example.com/d/x", true],
      ["http://localhost:3000/d/x", true],
      ["http://loops.example.com/d/x", false],
      ["javascript:alert(1)", false],
    ];
    for (const [link, ok] of cases) {
      const v = boot();
      v.toolResult(data({ link }));
      expect(v.els.open!.hidden).toBe(!ok);
    }
  });

  it("shows the URL as text when the host never answers open-link", async () => {
    const v = boot();
    await v.initialize();
    v.toolResult(data());
    const prevented = vi.fn();
    v.els.open!.listeners.click!({ preventDefault: prevented });
    expect(prevented).toHaveBeenCalled();
    expect(v.sent.some((s) => s.method === "ui/open-link")).toBe(true);
    expect(v.els.linkText!.hidden).toBe(true);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(v.els.linkText!.hidden).toBe(false);
    expect(v.els.linkText!.textContent).toBe("https://loops.example.com/d/x");
  });

  it("shows no title element: the picture carries it", () => {
    expect(viewHtml()).not.toContain('id="title"');
  });

  it("defaults to the light scheme until the theme is known", async () => {
    const css = viewHtml();
    expect(css).not.toContain("light-dark");
    expect(css).not.toContain("prefers-color-scheme");
    expect(css).not.toContain("color-scheme: light dark");
    const v = boot();
    await v.initialize();
    v.fromHost({ method: "ui/notifications/host-context-changed", params: { theme: "dark" } });
    expect(v.root.getAttribute("data-theme")).toBe("dark");
  });

  it("answers a non-error result without structuredContent with a neutral message", () => {
    const v = boot();
    v.toolResult({ content: [{ type: "text", text: "TITLE: secret model text" }] });
    expect(v.els.status!.textContent).toBe("This result has no diagram to show.");
    v.toolResult({ isError: true, content: [{ type: "text", text: "Busy today." }] });
    expect(v.els.status!.textContent).toBe("Busy today.");
  });

  it("sends the size again once initialized, even when the height is unchanged", async () => {
    const v = boot();
    v.toolResult(data());
    const before = v.sent.filter((s) => s.method === "ui/notifications/size-changed").length;
    expect(before).toBe(1);
    await v.initialize();
    const after = v.sent.filter((s) => s.method === "ui/notifications/size-changed");
    expect(after).toHaveLength(2);
    expect(after[1]!.params).toEqual(after[0]!.params);
  });
});
