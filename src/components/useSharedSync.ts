"use client";

import { useEffect, useRef, useState, type Dispatch } from "react";
import type { Diagram } from "@/model/schema";
import { newUuid } from "@/model/uuid";
import { restoreDiagram, type OpenedWorkspace } from "@/store/browser";
import type { EditorAction } from "@/store/editor";
import { createFollower, type Follower } from "@/store/sharedFollow";
import { createSharedSync, type ShareStatus, type SharedSync } from "@/store/sharedLink";
import { saveDiagram } from "@/store/storage";

/** Spec §6.3: how often a visible tab asks the server for a newer revision. */
export const POLL_MS = 60_000;

/**
 * Wires a shared diagram to the editor (spec §6): the decisions live in createFollower,
 * this only connects them to React, the page's events and the browser store. Does
 * nothing for a diagram that is not shared, not saved in this browser, or open in
 * another tab (which owns its sync).
 */
export function useSharedSync(
  opened: OpenedWorkspace,
  diagram: Diagram,
  locked: boolean,
  dispatch: Dispatch<EditorAction>,
): { status: ShareStatus | null; remove: () => Promise<boolean> } {
  const { link, store, owner } = opened;
  const localId = opened.diagram.id;
  const enabled = link !== undefined && store !== null && owner;
  const [status, setStatus] = useState<ShareStatus | null>(enabled ? "shared" : null);
  const sync = useRef<SharedSync | null>(null);
  const follower = useRef<Follower | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const s = createSharedSync({
      kv: store,
      localId,
      link,
      fetch: (...args) => fetch(...args),
      onConflict: (latest, mine, label) => follower.current?.conflict(latest, mine, label),
    });
    const f = createFollower({
      sync: s,
      localId,
      initial: opened.diagram,
      unpushed: link.unpushed === true,
      visible: () => document.visibilityState === "visible",
      loadRemote: (diagram, label) =>
        dispatch({ type: "loadRemote", diagram, label, changeSetId: newUuid() }),
      note: (text, tone) => dispatch({ type: "note", text, tone }),
      saveLocal: (d) => saveDiagram(store, d, new Date().toISOString()),
      saveCopy: async (copy) => (await restoreDiagram(copy)) === null,
      newId: newUuid,
      now: () => new Date().toISOString(),
    });
    sync.current = s;
    follower.current = f;
    setStatus(s.status());
    const unsubscribe = s.onStatus(setStatus);
    // Not at once: React's development double effect would start two syncs.
    const starter = setTimeout(() => f.start(), 0);
    const onWake = () => void f.poll();
    window.addEventListener("focus", onWake);
    document.addEventListener("visibilitychange", onWake);
    const timer = setInterval(onWake, POLL_MS);
    return () => {
      clearTimeout(starter);
      clearInterval(timer);
      window.removeEventListener("focus", onWake);
      document.removeEventListener("visibilitychange", onWake);
      unsubscribe();
      f.dispose();
      if (follower.current === f) follower.current = null;
      if (sync.current === s) sync.current = null;
    };
    // `opened` is fixed for the editor's life (it is keyed by the diagram).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, store, localId, link, dispatch]);

  useEffect(() => {
    follower.current?.setLocked(locked);
  }, [locked]);

  // After the effect above, so the first render (the diagram as opened) is not pushed.
  useEffect(() => {
    follower.current?.diagramChanged(diagram);
  }, [diagram]);

  return {
    status,
    async remove() {
      const done = (await sync.current?.remove()) ?? false;
      if (done) setStatus(null);
      return done;
    },
  };
}
