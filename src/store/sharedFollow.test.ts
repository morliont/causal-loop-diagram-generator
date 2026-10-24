import { describe, expect, it, vi } from "vitest";
import type { Diagram } from "@/model/schema";
import { buildSampleDiagram } from "@/sample/supportOverload";
import { createFollower, trackLock, type FollowerDeps } from "./sharedFollow";
import type { NewerDiagram } from "./sharedLink";

const LOCAL = "22222222-2222-4222-8222-222222222222";
const base: Diagram = { ...buildSampleDiagram(), id: LOCAL };
const titled = (title: string): Diagram => ({ ...base, title });
const server = (title: string) => ({ ...buildSampleDiagram(), id: "other-id", title });

function setup(over: Partial<FollowerDeps> = {}, over2: { unpushed?: boolean } = {}) {
  const check = vi.fn<() => Promise<NewerDiagram | null>>(async () => null);
  const push = vi.fn();
  const loadRemote = vi.fn();
  const note = vi.fn();
  const saveLocal = vi.fn(async () => {});
  const saveCopy = vi.fn(async () => true);
  const f = createFollower({
    sync: { check, push },
    localId: LOCAL,
    initial: base,
    unpushed: over2.unpushed ?? false,
    locked: false,
    visible: () => true,
    loadRemote,
    note,
    saveLocal,
    saveCopy,
    newId: () => "44444444-4444-4444-8444-444444444444",
    now: () => "2026-10-24T10:00:00.000Z",
    ...over,
  });
  return { f, check, push, loadRemote, note, saveLocal, saveCopy };
}

describe("pushing", () => {
  it("does not push the diagram as opened, nor one loaded from the server (echo guard)", async () => {
    const { f, push, check, loadRemote } = setup();
    f.diagramChanged(base);
    check.mockResolvedValueOnce({ newer: server("S"), rev: 5, label: "chat" });
    await f.poll();
    const loaded = loadRemote.mock.calls[0]![0] as Diagram;
    f.diagramChanged(loaded);
    expect(push).not.toHaveBeenCalled();
    const edited = titled("edit");
    f.diagramChanged(edited);
    f.diagramChanged(edited);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("pushes the local diagram first when the link says an edit was never confirmed", () => {
    const { f, push } = setup({}, { unpushed: true });
    f.start();
    expect(push).toHaveBeenCalledWith(base);
  });

  it("does not push on start when nothing is unpushed", () => {
    const { f, push, check } = setup();
    f.start();
    expect(push).not.toHaveBeenCalled();
    expect(check).toHaveBeenCalledTimes(1);
  });
});

describe("polling", () => {
  it("loads a newer diagram under the local id", async () => {
    const { f, check, loadRemote } = setup();
    check.mockResolvedValueOnce({ newer: server("S"), rev: 5, label: "chat" });
    await f.poll();
    expect(loadRemote).toHaveBeenCalledWith(
      expect.objectContaining({ id: LOCAL, title: "S" }),
      "chat",
    );
  });

  it("skips while hidden or locked", async () => {
    let visible = false;
    const { f, check } = setup({ visible: () => visible });
    await f.poll();
    visible = true;
    f.setLocked(true);
    await f.poll();
    expect(check).not.toHaveBeenCalled();
  });

  it("saves the newer diagram instead when the editor closed during the read", async () => {
    const { f, check, loadRemote, saveLocal } = setup();
    let resolve: (v: NewerDiagram) => void = () => {};
    check.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    const polling = f.poll();
    f.dispose();
    resolve({ newer: server("S"), rev: 5, label: "chat" });
    await polling;
    expect(loadRemote).not.toHaveBeenCalled();
    expect(saveLocal).toHaveBeenCalledWith(expect.objectContaining({ id: LOCAL, title: "S" }));
  });

  it("defers a diagram that arrives while locked until unlock", async () => {
    const { f, check, loadRemote } = setup();
    let resolve: (v: NewerDiagram) => void = () => {};
    check.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    const polling = f.poll();
    f.setLocked(true);
    resolve({ newer: server("S"), rev: 5, label: "chat" });
    await polling;
    expect(loadRemote).not.toHaveBeenCalled();
    f.setLocked(false);
    f.settle();
    expect(loadRemote).toHaveBeenCalledTimes(1);
  });
});

describe("conflicts", () => {
  it("loads the server version, saves the person's version and says so", async () => {
    const { f, loadRemote, saveCopy, note } = setup();
    f.conflict(server("S"), titled("mine"), "elsewhere");
    expect(loadRemote).toHaveBeenCalledWith(
      expect.objectContaining({ id: LOCAL, title: "S" }),
      "elsewhere",
    );
    expect(saveCopy).toHaveBeenCalledWith(
      expect.objectContaining({ title: "mine (your version)" }),
    );
    await vi.waitFor(() =>
      expect(note).toHaveBeenCalledWith(
        'Your last changes were saved as "mine (your version)".',
        "info",
      ),
    );
  });

  it("tells that the changes are only in Undo when the copy cannot be saved", async () => {
    const { f, note } = setup({ saveCopy: async () => false });
    f.conflict(server("S"), titled("mine"), "chat");
    await vi.waitFor(() =>
      expect(note).toHaveBeenCalledWith(
        "Your last changes could not be saved as a copy. Use Undo to get them back.",
        "error",
      ),
    );
  });

  it("after the editor closed, keeps both the server version and the copy in storage", async () => {
    const { f, loadRemote, saveLocal, saveCopy, note } = setup();
    f.dispose();
    f.conflict(server("S"), titled("mine"), "chat");
    await Promise.resolve();
    expect(loadRemote).not.toHaveBeenCalled();
    expect(note).not.toHaveBeenCalled();
    expect(saveLocal).toHaveBeenCalledWith(expect.objectContaining({ id: LOCAL, title: "S" }));
    expect(saveCopy).toHaveBeenCalledTimes(1);
  });

  it("while locked, defers the server version until unlock and still saves the copy", () => {
    const { f, loadRemote, saveCopy, saveLocal } = setup();
    f.setLocked(true);
    f.conflict(server("S"), titled("mine"), "chat");
    expect(loadRemote).not.toHaveBeenCalled();
    expect(saveCopy).toHaveBeenCalledTimes(1);
    f.setLocked(false);
    f.settle();
    expect(loadRemote).toHaveBeenCalledTimes(1);
    expect(saveLocal).not.toHaveBeenCalled();
  });

  it("stores a deferred server version if the editor closes while still locked", () => {
    const { f, loadRemote, saveLocal } = setup();
    f.setLocked(true);
    f.conflict(server("S"), titled("mine"), "chat");
    f.dispose();
    expect(loadRemote).not.toHaveBeenCalled();
    expect(saveLocal).toHaveBeenCalledWith(expect.objectContaining({ title: "S" }));
  });
});

describe("held pushes while a server version is deferred", () => {
  it("holds the AI result, shows the server version on unlock and keeps the result in the copy", () => {
    const { f, push, loadRemote, saveCopy } = setup();
    f.setLocked(true);
    f.conflict(server("S"), titled("mine"), "chat");
    const aiResult = titled("after the AI reply");
    f.diagramChanged(aiResult);
    expect(push).not.toHaveBeenCalled();
    f.setLocked(false);
    f.settle();
    expect(loadRemote).toHaveBeenCalledWith(expect.objectContaining({ title: "S" }), "chat");
    expect(saveCopy).toHaveBeenCalledTimes(2);
    const [first, second] = saveCopy.mock.calls.map((c) => (c as unknown as [Diagram])[0]);
    expect(second!.id).toBe(first!.id);
    expect(second!.title).toBe("mine (your version)");
    expect(second!.variables).toEqual(aiResult.variables);
    expect(push).not.toHaveBeenCalled();
    // Pushing resumes with the next edit.
    f.diagramChanged(titled("next"));
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("also saves a held diagram as a copy when the deferred version came from a poll", async () => {
    const { f, check, push, saveCopy, note } = setup();
    let resolve: (v: NewerDiagram) => void = () => {};
    check.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    const polling = f.poll();
    f.setLocked(true);
    resolve({ newer: server("S"), rev: 5, label: "chat" });
    await polling;
    f.diagramChanged(titled("AI"));
    expect(push).not.toHaveBeenCalled();
    f.setLocked(false);
    f.settle();
    expect(saveCopy).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(note).toHaveBeenCalled());
  });
});

describe("trackLock", () => {
  it("tells the follower about a lock before the reducer sees it, and about unlock after", () => {
    const order: string[] = [];
    const setLocked = vi.fn((l: boolean) => order.push(`follower:${l}`));
    const wrapped = trackLock(
      (a: { type: string }) => order.push(`reducer:${a.type}`),
      () => ({ setLocked }),
    );
    wrapped({ type: "lock" });
    wrapped({ type: "apply" });
    wrapped({ type: "unlock" });
    expect(order).toEqual([
      "follower:true",
      "reducer:lock",
      "reducer:apply",
      "reducer:unlock",
      "follower:false",
    ]);
  });

  it("a conflict right after a lock is deferred, even before any render", () => {
    const { f, loadRemote } = setup();
    const wrapped = trackLock(
      () => {},
      () => f,
    );
    wrapped({ type: "lock" });
    f.conflict(server("S"), titled("mine"), "chat");
    expect(loadRemote).not.toHaveBeenCalled();
    wrapped({ type: "unlock" });
    f.settle();
    expect(loadRemote).toHaveBeenCalledTimes(1);
  });
});

describe("batched apply and unlock", () => {
  it("keeps the AI result in the copy when apply and unlock happen with no diagramChanged between", () => {
    const { f, push, loadRemote, saveCopy } = setup();
    f.setLocked(true);
    f.conflict(server("S"), titled("mine"), "chat");
    // React batched the AI apply and the unlock: the follower hears of the unlock first.
    f.setLocked(false);
    expect(loadRemote).not.toHaveBeenCalled();
    const aiResult = titled("after the AI reply");
    f.diagramChanged(aiResult);
    f.settle();
    expect(push).not.toHaveBeenCalled();
    expect(loadRemote).toHaveBeenCalledWith(expect.objectContaining({ title: "S" }), "chat");
    const last = (saveCopy.mock.calls.at(-1) as unknown as [Diagram])[0];
    expect(last.variables).toEqual(aiResult.variables);
    expect(last.title).toBe("mine (your version)");
  });

  it("a server version arriving between unlock and settle is deferred, not dropped", async () => {
    const { f, check, loadRemote } = setup();
    f.setLocked(true);
    f.setLocked(false);
    check.mockResolvedValueOnce({ newer: server("S"), rev: 5, label: "chat" });
    await f.poll();
    expect(loadRemote).not.toHaveBeenCalled();
    f.settle();
    expect(loadRemote).not.toHaveBeenCalled();
  });

  it("settle with nothing due does nothing", () => {
    const { f, loadRemote } = setup();
    f.settle();
    expect(loadRemote).not.toHaveBeenCalled();
  });
});

describe("start state and copies", () => {
  it("starts locked when the editor is locked at creation", async () => {
    const { f, check } = setup({ locked: true });
    await f.poll();
    expect(check).not.toHaveBeenCalled();
  });

  it("keeps the copy's createdAt when updating it with the held diagram", () => {
    let t = 0;
    const { f, saveCopy } = setup({ now: () => `2026-10-24T10:00:0${t++}.000Z` });
    f.setLocked(true);
    f.conflict(server("S"), titled("mine"), "chat");
    f.diagramChanged(titled("AI"));
    f.setLocked(false);
    f.settle();
    const [first, second] = saveCopy.mock.calls.map((c) => (c as unknown as [Diagram])[0]);
    expect(second!.createdAt).toBe(first!.createdAt);
  });
});

describe("concurrent polls", () => {
  it("two polls at once load the newer diagram once", async () => {
    const { f, check, loadRemote } = setup();
    let resolve: (v: NewerDiagram) => void = () => {};
    check.mockReturnValue(new Promise((r) => (resolve = r)));
    const a = f.poll();
    const b = f.poll();
    resolve({ newer: server("S"), rev: 5, label: "chat" });
    await Promise.all([a, b]);
    expect(loadRemote).toHaveBeenCalledTimes(1);
    expect(check).toHaveBeenCalledTimes(1);
  });
});
