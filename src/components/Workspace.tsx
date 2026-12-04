"use client";

import { useCallback, useEffect, useReducer, useRef, useState, useSyncExternalStore } from "react";
import type { Command } from "@/commands/schema";
import { DiagramCanvas } from "@/components/canvas/DiagramCanvas";
import type { Diagram } from "@/model/schema";
import { exampleCopy } from "@/sample/examples";
import { buildSampleDiagram } from "@/sample/supportOverload";
import { createAutosaver, type Autosaver, type SaveStatus } from "@/store/autosave";
import { DiagramMenu, type DeleteResult, type MenuState } from "@/components/DiagramMenu";
import { ExportMenu } from "@/components/ExportMenu";
import { SharedMarker } from "@/components/SharedMarker";
import { useSharedSync } from "@/components/useSharedSync";
import { FeedbackButton } from "@/components/FeedbackButton";
import { createEmptyDiagram } from "@/model/diagram";
import { newUuid } from "@/model/uuid";
import { CAPS } from "@/model/caps";
import {
  lastOpenId,
  deleteDiagram,
  duplicateDiagram,
  openBlank,
  openExisting,
  openShared,
  restoreDiagram,
  savedDiagrams,
  openWorkspace,
  releaseDiagram,
  type OpenedWorkspace,
} from "@/store/browser";
import { editorReducer, startEditor, type EditorNote } from "@/store/editor";
import { canRedo, canUndo } from "@/store/history";
import { hasUnsavedText, historyShortcut } from "@/store/shortcuts";
import { SHARED_GONE, SHARE_STATUS_TEXT } from "@/store/sharedOpen";
import { saveDiagram } from "@/store/storage";

const noSubscribe = () => () => {};
/** Apple keyboards show ⌘; the server renders Ctrl and the browser corrects it after hydration. */
const useIsMac = () =>
  useSyncExternalStore(
    noSubscribe,
    () => /Mac|iPhone|iPad/.test(navigator.platform),
    () => false,
  );

/** A first visit starts from the sample, so there is something to explore. */
const newDiagram = (): Diagram => {
  const now = new Date().toISOString();
  return { ...buildSampleDiagram(), id: newUuid(), createdAt: now, updatedAt: now };
};

/** A new, empty diagram; it is stored only once it changes. */
const openBlankDiagram = () =>
  openBlank(createEmptyDiagram({ id: newUuid(), now: new Date().toISOString() }));

/** A fresh copy of an example (src/sample/examples), stored only once it changes. */
async function openExample(key: string): Promise<OpenedWorkspace | null> {
  const copy = await exampleCopy(key, new Date().toISOString());
  return copy ? openBlank(copy) : null;
}

const SHARED_FAILED =
  "This diagram could not be opened. Check your connection and reload the page.";

/**
 * Opens the saved diagram (spec §8), then hands it to the editor; switches diagrams.
 * `sharedId` opens a shared diagram instead (/d/{id}, spec §6.1); `shareOrigin` is the
 * public origin shown in the Shared marker.
 */
export function Workspace({ sharedId, shareOrigin }: { sharedId?: string; shareOrigin?: string }) {
  const [opened, setOpened] = useState<OpenedWorkspace | null>(null);
  // A shared link that could not be opened: gone from the server, or not reachable.
  const [unavailable, setUnavailable] = useState<"gone" | "failed" | null>(null);
  // The open editor's autosaver: switching saves the last change before letting go.
  const saver = useRef<Autosaver | null>(null);
  const onSaver = useCallback((s: Autosaver | null) => {
    saver.current = s;
  }, []);
  const switching = useRef(false);
  const [menu, setMenu] = useState<MenuState>({ open: false, message: null });
  const previous = useRef<string | null>(null);
  const focusMenu = useRef(false);

  // Let another tab have the previous diagram only now: the old editor's unmount, which
  // starts its last save, has already run when this effect does.
  useEffect(() => {
    const id = opened?.diagram.id ?? null;
    if (previous.current && previous.current !== id) releaseDiagram(previous.current);
    previous.current = id;
    if (focusMenu.current) {
      focusMenu.current = false;
      document.querySelector<HTMLButtonElement>(".cld-menu > button")?.focus();
    }
    // The address names what is open: a shared diagram's link, or the plain site. A
    // reload then reopens the same diagram.
    if (opened) {
      const wanted = opened.link ? `/d/${opened.link.sharedId}` : "/";
      if (location.pathname !== wanted && (opened.link || location.pathname.startsWith("/d/")))
        history.replaceState(null, "", wanted);
    }
  }, [opened]);

  /**
   * Opens the diagram `next` returns, after saving the open one. Returns a message when
   * that is not possible; the open diagram then stays open.
   */
  const switchTo = useCallback(
    async (next: () => Promise<OpenedWorkspace | null>): Promise<string | null> => {
      if (!opened || switching.current) return null;
      switching.current = true;
      try {
        const target = await next();
        if (!target) return "That diagram could not be opened.";
        if (target.diagram.id === opened.diagram.id) return null;
        if ((await saver.current?.flush()) === false) {
          releaseDiagram(target.diagram.id);
          return "This diagram could not be saved, so it stays open.";
        }
        focusMenu.current = true;
        setMenu({ open: false, message: null });
        setOpened(target);
        return null;
      } finally {
        switching.current = false;
      }
    },
    [opened],
  );
  const onOpen = useCallback((id: string) => switchTo(() => openExisting(id)), [switchTo]);

  /**
   * Deletes a saved diagram. Deleting the open one saves nothing more of it and moves to
   * the most recent other diagram, or a blank one when none is left.
   */
  const onDelete = useCallback(
    async (id: string): Promise<DeleteResult> => {
      if (!opened || switching.current) return { problem: "Please try again." };
      switching.current = true;
      try {
        if (id !== opened.diagram.id) return await deleteDiagram(id, false);
        await saver.current?.flush();
        // From here on nothing of this diagram may be written again (a change, the save
        // timer, pagehide), or the deleted diagram would come back.
        const resume = saver.current?.pause();
        const result = await deleteDiagram(id, true);
        if ("problem" in result) {
          resume?.();
          return result;
        }
        saver.current?.dispose();
        const rest = await savedDiagrams();
        const next =
          (rest[0] ? await openExisting(rest[0].id) : null) ?? (await openBlankDiagram());
        focusMenu.current = true;
        setOpened(next);
        return result;
      } finally {
        switching.current = false;
      }
    },
    [opened],
  );

  /** Saves a copy of a diagram (the open one with its latest change) and opens it. */
  const onDuplicate = useCallback(
    async (id: string): Promise<string | null> => {
      if (!opened || switching.current) return null;
      switching.current = true;
      let copy: string | null;
      try {
        if (id === opened.diagram.id && (await saver.current?.flush()) === false)
          return "This diagram could not be saved, so it was not copied.";
        copy = await duplicateDiagram(id);
      } finally {
        switching.current = false;
      }
      if (!copy) return "That diagram could not be copied.";
      const created = copy;
      return switchTo(() => openExisting(created));
    },
    [opened, switchTo],
  );
  const onNew = useCallback(() => switchTo(openBlankDiagram), [switchTo]);
  const onExample = useCallback((key: string) => switchTo(() => openExample(key)), [switchTo]);

  useEffect(() => {
    let live = true;
    // Development only: ?eval=<model>/<case> opens an eval draft (src/evals), unsaved.
    const draft = new URLSearchParams(location.search).get("eval");
    if (process.env.NODE_ENV === "development" && draft) {
      void import("@/evals/drafts.json").then(({ default: drafts }) => {
        const diagram = (drafts as Record<string, Diagram>)[draft];
        if (live && diagram) setOpened({ diagram, store: null, owner: true, isNew: false });
      });
      return () => {
        live = false;
      };
    }
    // ?example=<key> opens a copy of that example: a link to share. The parameter is
    // removed, so a reload opens the copy (once changed) rather than another one.
    const example = new URLSearchParams(location.search).get("example");
    void (async () => {
      if (sharedId) {
        const shared = await openShared(sharedId);
        if (!live) return;
        if (shared === "gone" || shared === null) setUnavailable(shared ?? "failed");
        else setOpened(shared);
        return;
      }
      const o =
        (example ? await openExample(example) : null) ??
        (await openWorkspace(newDiagram, lastOpenId(), true));
      if (!live) return;
      if (example) history.replaceState(null, "", location.pathname);
      setOpened(o);
    })();
    return () => {
      live = false;
    };
  }, [sharedId]);
  if (!opened && unavailable)
    return (
      <main className="cld-shared-gone">
        <p role="alert">{unavailable === "gone" ? SHARED_GONE : SHARED_FAILED}</p>
        <button
          type="button"
          onClick={() =>
            void openBlankDiagram().then((o) => {
              setUnavailable(null);
              setOpened(o);
            })
          }
        >
          New diagram
        </button>
      </main>
    );
  if (!opened)
    return (
      <main className="flex min-h-0 flex-1 flex-col">
        <header className="cld-header">
          <p>Opening…</p>
        </header>
      </main>
    );
  return (
    <Editor
      key={opened.diagram.id}
      opened={opened}
      onSaver={onSaver}
      onOpen={onOpen}
      onNew={onNew}
      onDelete={onDelete}
      onDuplicate={onDuplicate}
      onExample={onExample}
      menu={menu}
      onMenu={setMenu}
      shareOrigin={shareOrigin}
    />
  );
}

const STATUS_TEXT: Record<SaveStatus, string> = {
  saved: "Saved in this browser",
  saving: "Saving…",
  failed: "Changes can't be saved right now",
};

/** Asks once per page; the browser may keep the data even if it is evicting others. */
let persistAsked = false;
function askPersistence() {
  if (persistAsked) return;
  persistAsked = true;
  void navigator.storage?.persist?.().catch(() => {});
}

/**
 * Saves every change after a short pause (spec §8 autosave), and at once when the
 * page is hidden or closed. Only the tab that owns the diagram saves.
 */
function useAutosave(
  diagram: Diagram,
  opened: OpenedWorkspace,
  onSaver: (saver: Autosaver | null) => void,
): SaveStatus | null {
  const { store, owner, isNew } = opened;
  const canSave = store !== null && owner;
  // A blank new diagram has no status until its first change is saved.
  const [status, setStatus] = useState<SaveStatus | null>(
    canSave ? (isNew ? "saving" : opened.unsaved ? null : "saved") : null,
  );
  const saver = useRef<Autosaver | null>(null);
  const scheduled = useRef(isNew ? null : opened.diagram);

  useEffect(() => {
    if (!canSave) return;
    const s = createAutosaver(
      (d) => saveDiagram(store, d, new Date().toISOString()),
      (next) => {
        setStatus(next);
        if (next === "saved") askPersistence();
      },
    );
    saver.current = s;
    onSaver(s);
    const flush = () => void s.flush();
    const onVisibility = () => document.visibilityState === "hidden" && flush();
    // Inspector text is only a change once committed (Enter or leaving the field), and
    // a closing page does not reliably commit it, so the browser asks first.
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedText(document.activeElement)) e.preventDefault();
    };
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("visibilitychange", onVisibility);
      void s.flush();
      saver.current = null;
      onSaver(null);
    };
  }, [canSave, store, onSaver]);

  useEffect(() => {
    if (diagram === scheduled.current) return;
    scheduled.current = diagram;
    saver.current?.schedule(diagram);
  }, [diagram]);

  return status;
}

/** Holds the diagram being edited and its undo history. */
function Editor({
  opened,
  onSaver,
  onOpen,
  onNew,
  onDelete,
  onDuplicate,
  onExample,
  menu,
  onMenu,
  shareOrigin,
}: {
  opened: OpenedWorkspace;
  onSaver: (saver: Autosaver | null) => void;
  onOpen: (id: string) => Promise<string | null>;
  onNew: () => Promise<string | null>;
  onDelete: (id: string) => Promise<DeleteResult>;
  onDuplicate: (id: string) => Promise<string | null>;
  onExample: (key: string) => Promise<string | null>;
  menu: MenuState;
  onMenu: (update: (s: MenuState) => MenuState) => void;
  shareOrigin: string | undefined;
}) {
  const [{ history, note, pending }, rawDispatch] = useReducer(editorReducer, opened, (o) =>
    startEditor(o.diagram, o.problem),
  );
  const diagram = history.present.diagram;
  // While an AI reply is in flight (spec §3) the title and the open diagram stay put.
  const locked = pending !== null;
  const status = useAutosave(diagram, opened, onSaver);
  const shared = useSharedSync(opened, diagram, locked, rawDispatch);
  const dispatch = shared.dispatch;
  const sharedId = opened.link?.sharedId;
  const removeShared = async () => {
    const done = await shared.remove();
    // The address still names the removed link: a reload would show it as expired.
    if (done) window.history.replaceState(null, "", "/");
    return done;
  };
  const saveText =
    opened.store === null
      ? "Not saved"
      : !opened.owner
        ? "Open in another tab · changes here are not saved"
        : status
          ? STATUS_TEXT[status]
          : "Not saved yet";
  const warning = opened.store === null || !opened.owner || status === "failed";
  // Undo waits while a box is being dragged: the drop would otherwise land on the
  // undone diagram and wipe out the redo step that was just created.
  const [dragging, setDragging] = useState(false);
  const undoable = canUndo(history) && !dragging;
  const redoable = canRedo(history) && !dragging;

  const onCommands = useCallback(
    (commands: Command[]) => {
      dispatch({ type: "apply", commands, now: new Date().toISOString() });
    },
    [dispatch],
  );
  const onTidy = useCallback(
    () => dispatch({ type: "tidy", now: new Date().toISOString() }),
    [dispatch],
  );
  const onNote = useCallback(
    (text: string, tone: EditorNote["tone"]) => {
      dispatch({ type: "note", text, tone });
    },
    [dispatch],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const action = historyShortcut(e);
      if (!action || e.defaultPrevented || hasUnsavedText(e.target)) return;
      e.preventDefault();
      if (!dragging) dispatch({ type: action });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dragging, dispatch]);

  const isMac = useIsMac();
  const mod = isMac ? "⌘" : "Ctrl+";
  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <header className="cld-header">
        <h1 className="sr-only">{diagram.title}</h1>
        <TitleField
          title={diagram.title}
          locked={locked}
          onCommit={(title) => onCommands([{ op: "setTitle", title }])}
        />
        <p data-tone={warning ? "warning" : undefined}>{saveText}</p>
        {shared.status && (
          <p
            data-tone={
              shared.status === "shared" || shared.status === "pushing" ? undefined : "warning"
            }
          >
            {SHARE_STATUS_TEXT[shared.status]}
          </p>
        )}
        {sharedId && shared.status && shared.status !== "removed" && (
          <SharedMarker sharedId={sharedId} origin={shareOrigin} onRemove={removeShared} />
        )}
        {/* Only warnings are announced; "Saving…" after every edit would be noise. */}
        <span className="sr-only" role="status">
          {warning ? saveText : ""}
        </span>
        <FeedbackButton diagramTitle={diagram.title} />
        <ExportMenu diagram={diagram} />
        <DiagramMenu
          current={{ id: diagram.id, title: diagram.title }}
          canSave={opened.store !== null}
          locked={locked}
          // A blank new diagram is not stored yet, so it cannot be copied or deleted.
          currentSaved={!opened.unsaved || status !== null}
          onOpen={onOpen}
          onNew={onNew}
          onDelete={onDelete}
          onDuplicate={onDuplicate}
          onExample={onExample}
          onRestore={restoreDiagram}
          state={menu}
          onState={onMenu}
        />
        {/* aria-disabled rather than disabled: the button keeps focus at the end of history. */}
        <div className="cld-toolbar" role="group" aria-label="History">
          <button
            type="button"
            // Keep focus where it is: a blur would save unsaved inspector text as a new
            // step, which this click would then undo instead of the intended one.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => undoable && dispatch({ type: "undo" })}
            aria-disabled={!undoable}
            title={`Undo (${mod}Z)`}
          >
            Undo
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => redoable && dispatch({ type: "redo" })}
            aria-disabled={!redoable}
            title={`Redo (${mod}${isMac ? "⇧Z" : "Shift+Z"})`}
          >
            Redo
          </button>
        </div>
      </header>
      <div className="relative min-h-0 flex-1">
        <DiagramCanvas
          diagram={diagram}
          onCommands={onCommands}
          onNote={onNote}
          onDraggingChange={setDragging}
          onTidy={onTidy}
        />
        {/* Spec §7 loop notes: what the last edit did to the loops, or why it failed. */}
        <div className="cld-note-region" role="status" aria-live="polite">
          {note && (
            <div key={note.id} className="cld-note" data-tone={note.tone}>
              <span>{note.text}</span>
              {note.tone === "info" && undoable && (
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => dispatch({ type: "undo" })}
                >
                  Undo
                </button>
              )}
              <button
                type="button"
                className="cld-note-close"
                onClick={() => dispatch({ type: "dismissNote" })}
                aria-label="Dismiss"
              >
                ×
              </button>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}

/**
 * The diagram's title, edited in place: Enter or leaving the field saves it (one undo
 * step), Escape puts the old title back, an empty title is not saved.
 */
function TitleField({
  title,
  locked,
  onCommit,
}: {
  title: string;
  locked: boolean;
  onCommit: (title: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  // Escape blurs the field, and the blur must not save the abandoned text: the state
  // update clearing the draft has not happened yet when onBlur runs.
  const cancelled = useRef(false);
  const value = draft ?? title;
  const commit = () => {
    const next = draft?.trim().replace(/\s+/g, " ");
    setDraft(null);
    if (cancelled.current) {
      cancelled.current = false;
      return;
    }
    if (next && next !== title) onCommit(next);
  };
  return (
    <span className="cld-field cld-title">
      <input
        aria-label="Diagram title"
        value={value}
        readOnly={locked}
        maxLength={CAPS.titleLength}
        size={Math.max(8, Math.min(value.length + 1, 40))}
        data-dirty={draft !== null && draft !== title ? "" : undefined}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            // Handled here: the canvas must not also close its panel or hover card.
            e.preventDefault();
            cancelled.current = true;
            e.currentTarget.blur();
          }
        }}
      />
    </span>
  );
}
