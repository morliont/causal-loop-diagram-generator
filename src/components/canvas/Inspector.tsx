"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { LabelledLoop } from "@/analysis/numbering";
import {
  descriptionEdit,
  explanationEdit,
  lockEdit,
  loopDescriptionEdit,
  loopNameEdit,
  loopWalk,
  loopsThrough,
  nameEdit,
  signReading,
  type Edit,
  type WalkStep,
} from "@/canvas/inspect";
import type { Command } from "@/commands/schema";
import { CAPS } from "@/model/caps";
import { getOwn } from "@/model/records";
import type { Diagram } from "@/model/schema";

/** The selected element; a loop is identified by its key. */
export type Selection = { kind: "variable" | "link" | "loop"; id: string } | null;

interface Props {
  diagram: Diagram;
  selection: NonNullable<Selection>;
  loops: readonly LabelledLoop[];
  onCommands: (commands: Command[]) => void;
  onClose: () => void;
  /** A step of the loop walk is hovered or focused (null when it no longer is). */
  onWalkFocus: (step: WalkStep | null) => void;
  /** A rename request for a variable (double-click): focus and select its name. */
  focusName: { id: string; n: number } | null;
  /** Opens a loop in the inspector (from a variable's or link's "Part of" list). */
  onSelectLoop: (key: string) => void;
  /** Removes the selected variable or link. */
  onDelete: () => void;
}

/** Spec §7 inspector: edits the selected variable or link. Each commit is one undo step. */
export function Inspector({
  diagram,
  selection,
  loops,
  onCommands,
  onClose,
  onWalkFocus,
  focusName,
  onSelectLoop,
  onDelete,
}: Props) {
  const commit = (edit: Edit): string | null => {
    if ("error" in edit) return edit.error;
    if (edit.command) onCommands([edit.command]);
    return null;
  };

  return (
    <aside className="cld-inspector" aria-label="Inspector">
      <button type="button" className="cld-inspector-close" onClick={onClose} aria-label="Close">
        ×
      </button>
      {selection.kind === "variable" && (
        <VariableFields diagram={diagram} id={selection.id} commit={commit} focusName={focusName} />
      )}
      {selection.kind === "link" && (
        <LinkFields diagram={diagram} id={selection.id} commit={commit} onCommands={onCommands} />
      )}
      {selection.kind !== "loop" && (
        <>
          <PartOf
            loops={loopsThrough(loops, selection.kind, selection.id)}
            onSelect={onSelectLoop}
          />
          <button type="button" className="cld-inspector-delete" onClick={onDelete}>
            Delete {selection.kind}
          </button>
        </>
      )}
      {selection.kind === "loop" && (
        <LoopFields
          diagram={diagram}
          loop={loops.find((l) => l.key === selection.id)}
          commit={commit}
          onWalkFocus={onWalkFocus}
        />
      )}
    </aside>
  );
}

type Commit = (edit: Edit) => string | null;

/** The loops the selected variable or link is part of; each opens that loop. */
function PartOf({
  loops,
  onSelect,
}: {
  loops: readonly LabelledLoop[];
  onSelect: (key: string) => void;
}) {
  return (
    <div className="cld-part-of">
      <h3>Part of</h3>
      {loops.length === 0 ? (
        <p className="cld-muted">No loop yet.</p>
      ) : (
        <ul>
          {loops.map((l) => (
            <li key={l.key}>
              <button type="button" onClick={() => onSelect(l.key)}>
                <span className="cld-loop-label" data-type={l.type}>
                  {l.label}
                </span>{" "}
                {l.name ?? (l.type === "R" ? "Reinforcing loop" : "Balancing loop")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function VariableFields({
  diagram,
  id,
  commit,
  focusName,
}: {
  diagram: Diagram;
  id: string;
  commit: Commit;
  focusName: { id: string; n: number } | null;
}) {
  const variable = getOwn(diagram.variables, id);
  if (!variable) return null;
  return (
    <>
      <h2 className="cld-inspector-kind">Variable</h2>
      <TextField
        key={`${id}-name`}
        label="Name"
        value={variable.name}
        maxLength={CAPS.nameLength}
        focusRequest={focusName?.id === id ? focusName.n : 0}
        onCommit={(raw) => commit(nameEdit(diagram, id, raw))}
      />
      <TextField
        key={`${id}-description`}
        label="Description"
        hint="What does it measure?"
        value={variable.description ?? ""}
        placeholder="e.g. How happy customers are with the service"
        maxLength={CAPS.descriptionLength}
        multiline
        onCommit={(raw) => commit(descriptionEdit(diagram, id, raw))}
      />
      {/* #72: a lock binds the assistant, never this person's own edits or undo. */}
      <label className="cld-check">
        <input
          type="checkbox"
          checked={variable.locked === true}
          onChange={(e) => commit(lockEdit(diagram, id, e.target.checked))}
        />
        Locked{" "}
        <span className="cld-muted">
          — the assistant will not change or remove it; you still can
        </span>
      </label>
    </>
  );
}

function LinkFields({
  diagram,
  id,
  commit,
  onCommands,
}: {
  diagram: Diagram;
  id: string;
  commit: Commit;
  onCommands: (commands: Command[]) => void;
}) {
  const link = getOwn(diagram.links, id);
  if (!link) return null;
  const cause = getOwn(diagram.variables, link.from)?.name ?? link.from;
  const effect = getOwn(diagram.variables, link.to)?.name ?? link.to;
  return (
    <>
      <h2 className="cld-inspector-kind">Link</h2>
      <p className="cld-inspector-title">
        {cause} <span aria-hidden="true">→</span>
        <span className="sr-only">affects</span> {effect}
      </p>
      <div className="cld-polarity" role="group" aria-label="Sign">
        {(["+", "-"] as const).map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={link.polarity === p}
            onClick={() =>
              link.polarity !== p && onCommands([{ op: "updateLink", link: id, polarity: p }])
            }
          >
            <span
              aria-hidden
              className="cld-polarity-sign"
              data-polarity={p === "+" ? "plus" : "minus"}
            >
              {p === "+" ? "+" : "−"}
            </span>
            {p === "+" ? "Same direction" : "Opposite direction"}
          </button>
        ))}
      </div>
      <label className="cld-check">
        <input
          type="checkbox"
          checked={link.delay}
          onChange={(e) => onCommands([{ op: "updateLink", link: id, delay: e.target.checked }])}
        />
        Delay <span className="cld-muted">— the effect takes noticeably longer to show</span>
      </label>
      <p className="cld-reading" aria-live="polite">
        {signReading(link.polarity, link.delay, cause, effect)}
      </p>
      <TextField
        key={`${id}-explanation`}
        label="Why?"
        hint="The reason, in your own words."
        value={link.explanation ?? ""}
        placeholder={`Why does ${cause} affect ${effect}?`}
        maxLength={CAPS.explanationLength}
        multiline
        onCommit={(raw) => commit(explanationEdit(diagram, id, raw))}
      />
    </>
  );
}

function LoopFields({
  diagram,
  loop,
  commit,
  onWalkFocus,
}: {
  diagram: Diagram;
  loop: LabelledLoop | undefined;
  commit: Commit;
  onWalkFocus: (step: WalkStep | null) => void;
}) {
  if (!loop) return null;
  const walk = loopWalk(diagram, loop);
  const kind = loop.type === "R" ? "Reinforcing loop" : "Balancing loop";
  return (
    <>
      <h2 className="cld-inspector-kind">{kind}</h2>
      <p className="cld-inspector-title">
        <span className="cld-loop-label" data-type={loop.type}>
          {loop.label}
        </span>
        {loop.name && ` ${loop.name}`}
      </p>
      <div className="cld-reading">
        <p className="cld-verdict">{walk.verdict}</p>
        <p>{walk.detail}</p>
        <details className="cld-walk" open>
          <summary>Walk through the loop</summary>
          <ol>
            {walk.steps.map((step) => (
              <li key={step.id} tabIndex={0} {...walkFocusHandlers(step, onWalkFocus)}>
                {step.name} <WalkDirection up={step.up} delayed={step.delayed} />
              </li>
            ))}
            <li
              className="cld-walk-return"
              tabIndex={0}
              {...walkFocusHandlers(walk.returns, onWalkFocus)}
            >
              Back to {walk.returns.name}:{" "}
              <WalkDirection up={walk.returns.up} delayed={walk.returns.delayed} />
            </li>
          </ol>
        </details>
      </div>
      <TextField
        key={`${loop.key}-name`}
        label="Name"
        value={loop.name ?? ""}
        placeholder="e.g. Burnout spiral"
        maxLength={CAPS.loopNameLength}
        onCommit={(raw) => commit(loopNameEdit(loop, raw))}
      />
      <TextField
        key={`${loop.key}-${loop.type}-description`}
        label="Story"
        hint="What happens when this loop runs, in your own words."
        value={loop.description ?? ""}
        placeholder="e.g. When waits grow, agents burn out and leave, so waits grow even more."
        maxLength={CAPS.descriptionLength}
        multiline
        onCommit={(raw) => commit(loopDescriptionEdit(loop, raw))}
      />
    </>
  );
}

/**
 * Hovering or focusing a step highlights its box and incoming link on the canvas, so
 * the text can be matched to the diagram without putting marks on it (spec §7).
 */
function walkFocusHandlers(step: WalkStep, onWalkFocus: (step: WalkStep | null) => void) {
  return {
    onMouseEnter: () => onWalkFocus(step),
    onMouseLeave: () => onWalkFocus(null),
    onFocus: () => onWalkFocus(step),
    onBlur: () => onWalkFocus(null),
  };
}

/** "rises ↑" or "falls ↓"; the arrow is decoration, the word carries the meaning. */
function WalkDirection({ up, delayed }: { up: boolean; delayed: boolean }) {
  return (
    <span className="cld-walk-direction">
      {up ? "rises" : "falls"} <span aria-hidden>{up ? "↑" : "↓"}</span>
      {delayed && ", after a delay"}
    </span>
  );
}

/**
 * A text field that commits on Enter or when it loses focus, and restores the saved
 * text on Escape. Shift+Enter adds a line break in multi-line fields. An external
 * change to `value` (undo, another edit) replaces the draft.
 */
function TextField({
  label,
  hint,
  value,
  placeholder,
  maxLength,
  multiline = false,
  focusRequest = 0,
  onCommit,
}: {
  label: string;
  hint?: string;
  value: string;
  placeholder?: string;
  maxLength: number;
  multiline?: boolean;
  /** Each new value moves focus into the field and selects its text. */
  focusRequest?: number;
  onCommit: (raw: string) => string | null;
}) {
  const fieldId = useId();
  const inputRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  useEffect(() => {
    if (focusRequest === 0) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusRequest]);
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  const [error, setError] = useState<string | null>(null);
  if (value !== seen) {
    setSeen(value);
    setDraft(value);
    setError(null);
  }

  // Escape blurs the field; the blur that follows must not save the cancelled text.
  const cancelled = useRef(false);
  const save = () => {
    if (cancelled.current) {
      cancelled.current = false;
      return;
    }
    const message = draft === value ? null : onCommit(draft);
    setError(message);
    // Accepted: show the stored text (e.g. without padding). A changed value resets it again.
    if (!message) setDraft(value);
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    // keyCode 229: Safari reports IME composition this way instead of isComposing.
    const composing = e.nativeEvent.isComposing || e.keyCode === 229;
    if (e.key === "Enter" && !(multiline && e.shiftKey) && !composing) {
      e.preventDefault();
      save();
    } else if (e.key === "Escape") {
      e.preventDefault();
      setDraft(value);
      setError(null);
      cancelled.current = true;
      e.currentTarget.blur();
    }
  };
  const shared = {
    id: fieldId,
    value: draft,
    placeholder,
    maxLength,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setDraft(e.target.value),
    onBlur: save,
    onKeyDown,
    "aria-invalid": error ? true : undefined,
    // Cmd/Ctrl+Z goes to the app's undo unless the field has unsaved text.
    "data-dirty": draft !== value || undefined,
    "aria-describedby": error ? `${fieldId}-error` : hint ? `${fieldId}-hint` : undefined,
  };

  return (
    <div className="cld-field">
      <label htmlFor={fieldId}>{label}</label>
      {multiline ? (
        <textarea ref={inputRef} rows={3} {...shared} />
      ) : (
        <input ref={inputRef} type="text" {...shared} />
      )}
      {error ? (
        <p id={`${fieldId}-error`} className="cld-field-error" role="alert">
          {error}
        </p>
      ) : (
        hint && (
          <p id={`${fieldId}-hint`} className="cld-muted">
            {hint}
          </p>
        )
      )}
    </div>
  );
}
