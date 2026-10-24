"use client";

import { useEffect, useRef, useState, type Dispatch } from "react";
import type { Diagram } from "@/model/schema";
import { newUuid } from "@/model/uuid";
import { restoreDiagram, type OpenedWorkspace } from "@/store/browser";
import type { EditorAction } from "@/store/editor";
import { createSharedSync, type ShareStatus, type SharedSync } from "@/store/sharedLink";
import { conflictCopy } from "@/store/sharedOpen";
import { saveDiagram } from "@/store/storage";

/** Spec §6.3: how often a visible tab asks the server for a newer revision. */
export const POLL_MS = 60_000;

/** The server's diagram under this browser's id (the server keeps whatever id it was given). */
const asLocal = (d: Diagram, localId: string): Diagram => ({ ...d, id: localId });

/**
 * Follows a shared diagram (spec §6): pushes the person's edits, picks up newer revisions
 * when the tab regains focus or becomes visible and every minute, and keeps the person's
 * version as a separate diagram on a conflict. Does nothing for a diagram that is not
 * shared, not saved in this browser, or open in another tab (which owns its sync).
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
  // The latest diagram already handled: one loaded from the server must not be pushed back.
  const served = useRef<Diagram>(opened.diagram);
  const lockedNow = useRef(locked);
  useEffect(() => {
    lockedNow.current = locked;
  }, [locked]);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const s = createSharedSync({
      kv: store,
      localId,
      link,
      fetch: (...args) => fetch(...args),
      onConflict(latest, mine, label) {
        const remote = asLocal(latest, localId);
        served.current = remote;
        dispatch({ type: "loadRemote", diagram: remote, label, changeSetId: newUuid() });
        const copy = conflictCopy(mine, new Date().toISOString(), newUuid());
        void restoreDiagram(copy).then((problem) =>
          dispatch(
            problem
              ? { type: "note", text: problem, tone: "error" }
              : {
                  type: "note",
                  text: `Your last changes were saved as "${copy.title}".`,
                  tone: "info",
                },
          ),
        );
      },
    });
    sync.current = s;
    setStatus(s.status());
    const unsubscribe = s.onStatus(setStatus);

    const poll = async () => {
      if (lockedNow.current || document.visibilityState !== "visible") return;
      const found = await s.check();
      if (!found) return;
      const remote = asLocal(found.newer, localId);
      if (live) {
        served.current = remote;
        dispatch({
          type: "loadRemote",
          diagram: remote,
          label: found.label,
          changeSetId: newUuid(),
        });
      } else {
        // The editor closed while reading; the revision is taken, so keep what it brought.
        void saveDiagram(store, remote, new Date().toISOString()).catch(() => {});
      }
    };
    const onWake = () => void poll();
    void poll();
    window.addEventListener("focus", onWake);
    document.addEventListener("visibilitychange", onWake);
    const timer = setInterval(onWake, POLL_MS);
    return () => {
      live = false;
      unsubscribe();
      clearInterval(timer);
      window.removeEventListener("focus", onWake);
      document.removeEventListener("visibilitychange", onWake);
      if (sync.current === s) sync.current = null;
    };
  }, [enabled, store, localId, link, dispatch]);

  // After the effect above, so the first render (the diagram as opened) is not pushed.
  useEffect(() => {
    if (diagram === served.current) return;
    served.current = diagram;
    sync.current?.push(diagram);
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
