import type { Diagram } from "@/model/schema";
import { type ChangeLabel, type NewerDiagram, type SharedSync } from "./sharedLink";
import { conflictCopy } from "./sharedOpen";

/** Everything the follower needs from outside, so its decisions can be tested in node. */
export interface FollowerDeps {
  sync: { push: SharedSync["push"]; check: () => Promise<NewerDiagram | null> };
  localId: string;
  /** The diagram as opened. */
  initial: Diagram;
  /** The link record says an edit was queued and never confirmed. */
  unpushed: boolean;
  /** The editor is locked (an AI reply in flight) when the session is created. */
  locked: boolean;
  visible(): boolean;
  /** Puts a server version into the open editor (one undo step). */
  loadRemote(d: Diagram, label: ChangeLabel): void;
  note(text: string, tone: "info" | "error"): void;
  /** Stores a server version under the local id (the editor is gone or cannot take it). */
  saveLocal(d: Diagram): Promise<void>;
  /** Stores the person's version as a separate diagram; false when that failed. */
  saveCopy(d: Diagram): Promise<boolean>;
  newId(): string;
  now(): string;
}

export interface Follower {
  /** Call once the editor is open: sends an unconfirmed local edit, then reads. */
  start(): void;
  /** The open diagram changed (every render that has a new diagram). */
  diagramChanged(d: Diagram): void;
  /**
   * Lock takes effect at once; unlock only marks the release as due, and `settle()`
   * performs it once the follower has seen the diagram the unlock came with.
   */
  setLocked(locked: boolean): void;
  /** Call after `diagramChanged` for the render that followed an unlock. */
  settle(): void;
  /** Asks the server for a newer revision and takes it. */
  poll(): Promise<void>;
  /** The server held a newer revision than the push's base (from createSharedSync). */
  conflict(latest: Diagram, mine: Diagram, label: ChangeLabel): void;
  /** The editor closed: nothing more goes to it, what arrives is stored instead. */
  dispose(): void;
}

const COPY_FAILED = "Your last changes could not be saved as a copy. Use Undo to get them back.";

/**
 * Wraps the editor's dispatch so the follower knows the lock the moment the reducer does
 * (an effect would run later, and a server version loaded in between would be dropped).
 */
export function trackLock<A extends { type: string }>(
  dispatch: (action: A) => void,
  follower: () => Pick<Follower, "setLocked"> | null,
): (action: A) => void {
  return (action) => {
    if (action.type === "lock") follower()?.setLocked(true);
    dispatch(action);
    if (action.type === "unlock") follower()?.setLocked(false);
  };
}

/**
 * The decisions around a shared diagram open in the editor (spec §6): what to push, when
 * a server version may go into the editor, and where it goes when it may not. A server
 * version is never dropped: it is shown, deferred until the editor unlocks, or stored.
 */
export function createFollower(deps: FollowerDeps): Follower {
  const { localId } = deps;
  let live = true;
  let locked = deps.locked;
  // The editor unlocked, but the diagram that came with it is not yet seen (see settle).
  let unlockDue = false;
  // The latest diagram already handled: one loaded from the server must not be pushed back.
  let handled = deps.initial;
  let deferred: { diagram: Diagram; label: ChangeLabel } | null = null;
  // While a server version is deferred, the editor's newest diagram is held, not pushed:
  // pushing it would overwrite the server version. It is kept in the "(your version)" copy.
  let held: Diagram | null = null;
  let copyOf: { id: string; title: string; createdAt: string } | null = null;
  let polling: Promise<void> | null = null;

  const asLocal = (d: Diagram): Diagram => ({ ...d, id: localId });
  const store = (d: Diagram) => void deps.saveLocal(d).catch(() => {});

  /** The held diagram goes into the copy (the conflict's own, or a new one). */
  function keepHeld(): Promise<boolean> | null {
    if (!held) return null;
    const mine = held;
    held = null;
    const copy = copyOf
      ? {
          ...mine,
          id: copyOf.id,
          title: copyOf.title,
          createdAt: copyOf.createdAt,
          updatedAt: deps.now(),
        }
      : conflictCopy(mine, deps.now(), deps.newId());
    copyOf = { id: copy.id, title: copy.title, createdAt: copy.createdAt };
    return deps.saveCopy(copy).catch(() => false);
  }

  function tell(saving: Promise<boolean>, title: string) {
    void saving.then((saved) => {
      if (!live) return;
      if (saved) deps.note(`Your last changes were saved as "${title}".`, "info");
      else deps.note(COPY_FAILED, "error");
    });
  }

  function show(remote: Diagram, label: ChangeLabel) {
    handled = remote;
    deps.loadRemote(remote, label);
  }

  /** A server version arrives: into the editor now, later, or into storage. */
  function receive(remote: Diagram, label: ChangeLabel) {
    if (!live) store(remote);
    else if (locked) deferred = { diagram: remote, label };
    else show(remote, label);
  }

  return {
    start() {
      if (deps.unpushed) deps.sync.push(deps.initial);
      void this.poll();
    },

    diagramChanged(d) {
      if (d === handled) return;
      handled = d;
      if (deferred) held = d;
      else deps.sync.push(d);
    },

    setLocked(next) {
      if (next) {
        locked = true;
        unlockDue = false;
      } else if (locked) unlockDue = true;
    },

    settle() {
      if (!unlockDue) return;
      unlockDue = false;
      locked = false;
      if (!live || !deferred) return;
      const { diagram, label } = deferred;
      deferred = null;
      show(diagram, label);
      // The held diagram is in the copy; the editor now shows the server's.
      const saving = keepHeld();
      if (saving && copyOf) tell(saving, copyOf.title);
    },

    poll() {
      if (!live || locked || !deps.visible()) return Promise.resolve();
      // Focus and visibilitychange fire together: one read, one load.
      polling ??= (async () => {
        try {
          const found = await deps.sync.check();
          if (found) receive(asLocal(found.newer), found.label);
        } finally {
          polling = null;
        }
      })();
      return polling;
    },

    conflict(latest, mine, label) {
      receive(asLocal(latest), label);
      const copy = conflictCopy(mine, deps.now(), deps.newId());
      copyOf = { id: copy.id, title: copy.title, createdAt: copy.createdAt };
      tell(
        deps.saveCopy(copy).catch(() => false),
        copy.title,
      );
    },

    dispose() {
      live = false;
      // A copy saved after this is listed in the Diagrams menu but not announced (deferred).
      if (deferred) {
        store(deferred.diagram);
        deferred = null;
        void keepHeld();
      }
    },
  };
}
