import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Diagram } from "@/model/schema";
import { createAutosaver, type SaveStatus } from "./autosave";

const version = (n: number) => ({ id: "d", title: String(n) }) as unknown as Diagram;

describe("createAutosaver", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("saves only the last change, 500 ms after it", async () => {
    const saved: string[] = [];
    const statuses: SaveStatus[] = [];
    const saver = createAutosaver(
      async (d) => void saved.push(d.title),
      (s) => statuses.push(s),
    );
    saver.schedule(version(1));
    await vi.advanceTimersByTimeAsync(400);
    saver.schedule(version(2));
    await vi.advanceTimersByTimeAsync(400);
    expect(saved).toEqual([]);
    await vi.advanceTimersByTimeAsync(100);
    expect(saved).toEqual(["2"]);
    expect(statuses.at(-1)).toBe("saved");
  });

  it("saves a waiting change at once on flush", async () => {
    const saved: string[] = [];
    const saver = createAutosaver(
      async (d) => void saved.push(d.title),
      () => {},
    );
    saver.schedule(version(1));
    await saver.flush();
    expect(saved).toEqual(["1"]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(saved).toEqual(["1"]);
  });

  it("starts a newer save at once, even while an older one is still running", async () => {
    const started: string[] = [];
    const statuses: SaveStatus[] = [];
    let release!: () => void;
    const slow = new Promise<void>((r) => (release = r));
    const saver = createAutosaver(
      async (d) => {
        started.push(d.title);
        if (d.title === "1") await slow;
      },
      (s) => statuses.push(s),
    );
    saver.schedule(version(1));
    const first = saver.flush();
    saver.schedule(version(2));
    void saver.flush();
    expect(started).toEqual(["1", "2"]);
    await Promise.resolve();
    // The newest save finished first and reported; the older one stays silent.
    expect(statuses.at(-1)).toBe("saved");
    const count = statuses.length;
    release();
    await first;
    expect(statuses.length).toBe(count);
  });

  it("keeps a failed change and retries it on the next flush", async () => {
    const statuses: SaveStatus[] = [];
    const saved: string[] = [];
    let fail = true;
    const saver = createAutosaver(
      async (d) => {
        if (fail) throw new Error("quota");
        saved.push(d.title);
      },
      (s) => statuses.push(s),
    );
    saver.schedule(version(1));
    expect(await saver.flush()).toBe(false);
    expect(statuses.at(-1)).toBe("failed");
    fail = false;
    expect(await saver.flush()).toBe(true);
    expect(saved).toEqual(["1"]);
    expect(statuses.at(-1)).toBe("saved");
  });

  it("does not retry an older failed change once a newer one was saved", async () => {
    const saved: string[] = [];
    let release!: () => void;
    const slow = new Promise<void>((r) => (release = r));
    const saver = createAutosaver(
      async (d) => {
        if (d.title === "1") {
          await slow;
          throw new Error("quota");
        }
        saved.push(d.title);
      },
      () => {},
    );
    saver.schedule(version(1));
    const first = saver.flush();
    saver.schedule(version(2));
    await saver.flush();
    release();
    await first;
    await saver.flush();
    expect(saved).toEqual(["2"]);
  });

  it("drops a waiting change when disposed", async () => {
    const saved: string[] = [];
    const saver = createAutosaver(
      async (d) => void saved.push(d.title),
      () => {},
    );
    saver.schedule(version(1));
    saver.dispose();
    await vi.advanceTimersByTimeAsync(1000);
    expect(saved).toEqual([]);
  });

  it("starts the save straight away on flush, so it still runs as the page closes", () => {
    const saved: string[] = [];
    const saver = createAutosaver(
      async (d) => void saved.push(d.title),
      () => {},
    );
    saver.schedule(version(1));
    void saver.flush();
    expect(saved).toEqual(["1"]);
  });

  it("holds every save while paused, and saves the waiting change after resuming", async () => {
    const saved: string[] = [];
    const saver = createAutosaver(
      async (d) => void saved.push(d.title),
      () => {},
    );
    const resume = saver.pause();
    saver.schedule(version(1));
    await saver.flush();
    await vi.advanceTimersByTimeAsync(1000);
    expect(saved).toEqual([]);
    resume();
    await vi.advanceTimersByTimeAsync(500);
    expect(saved).toEqual(["1"]);
  });
});
