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

  it("never lets an older save finish after a newer one", async () => {
    const finished: string[] = [];
    let release!: () => void;
    const slow = new Promise<void>((r) => (release = r));
    const saver = createAutosaver(
      async (d) => {
        if (d.title === "1") await slow;
        finished.push(d.title);
      },
      () => {},
    );
    saver.schedule(version(1));
    const first = saver.flush();
    saver.schedule(version(2));
    const second = saver.flush();
    release();
    await Promise.all([first, second]);
    expect(finished).toEqual(["1", "2"]);
  });

  it("reports a failed save and recovers with the next change", async () => {
    const statuses: SaveStatus[] = [];
    let fail = true;
    const saver = createAutosaver(
      async () => {
        if (fail) throw new Error("quota");
      },
      (s) => statuses.push(s),
    );
    saver.schedule(version(1));
    await saver.flush();
    expect(statuses.at(-1)).toBe("failed");
    fail = false;
    saver.schedule(version(2));
    await saver.flush();
    expect(statuses.at(-1)).toBe("saved");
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
});
