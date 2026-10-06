"use client";

import { useId, useRef, useState } from "react";
import {
  descriptionEdit,
  explanationEdit,
  nameEdit,
  signReading,
  type Edit,
} from "@/canvas/inspect";
import type { Command } from "@/commands/schema";
import { CAPS } from "@/model/caps";
import { getOwn } from "@/model/records";
import type { Diagram } from "@/model/schema";

export type Selection = { kind: "variable" | "link"; id: string } | null;

interface Props {
  diagram: Diagram;
  selection: NonNullable<Selection>;
  onCommands: (commands: Command[]) => void;
  onClose: () => void;
}

/** Spec §7 inspector: edits the selected variable or link. Each commit is one undo step. */
export function Inspector({ diagram, selection, onCommands, onClose }: Props) {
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
      {selection.kind === "variable" ? (
        <VariableFields diagram={diagram} id={selection.id} commit={commit} />
      ) : (
        <LinkFields diagram={diagram} id={selection.id} commit={commit} onCommands={onCommands} />
      )}
    </aside>
  );
}

type Commit = (edit: Edit) => string | null;

function VariableFields({ diagram, id, commit }: { diagram: Diagram; id: string; commit: Commit }) {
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
        {cause} <span aria-label="affects">→</span> {effect}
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
  onCommit,
}: {
  label: string;
  hint?: string;
  value: string;
  placeholder?: string;
  maxLength: number;
  multiline?: boolean;
  onCommit: (raw: string) => string | null;
}) {
  const fieldId = useId();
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
      {multiline ? <textarea rows={3} {...shared} /> : <input type="text" {...shared} />}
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
