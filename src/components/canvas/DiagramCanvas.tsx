"use client";

import {
  Background,
  BackgroundVariant,
  BaseEdge,
  ControlButton,
  Controls,
  Handle,
  useConnection,
  MarkerType,
  Panel,
  Position,
  ReactFlow,
  ViewportPortal,
  type Edge,
  type FitViewOptions,
  type ReactFlowInstance,
  type EdgeProps,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { coachingFor } from "@/analysis/patterns";
import { moveCommand, snapToCell, withPosition } from "@/canvas/drag";
import { analyseView, buildView, structureKey, type LinkView } from "@/canvas/view";
import type { Command } from "@/commands/schema";
import { delayTicks } from "@/layout/arc";
import { GRID, type Point, type Rect } from "@/layout/grid";
import { visibleMarkers } from "@/layout/markers";
import type { Diagram, Position as Cell } from "@/model/schema";
import { getOwn } from "@/model/records";
import { isTextField } from "@/store/shortcuts";
import { GestureHints } from "./GestureHints";
import { Inspector, type Selection } from "./Inspector";
import { HoverCard } from "./HoverCard";
import { NewVariableField } from "./NewVariableField";
import { LoopLegend } from "./LoopLegend";
import { hoverCard, type HoverTarget } from "@/canvas/hover";
import type { WalkStep } from "@/canvas/inspect";
import { newLink, newVariable } from "@/canvas/create";
import { revealViewport } from "@/canvas/reveal";

type VariableNode = Node<
  {
    name: string;
    lines: string[];
    dimmed: boolean;
    selected: boolean;
    walkFocus: boolean;
    locked: boolean;
  },
  "variable"
>;
type ArcEdge = Edge<
  {
    link: LinkView;
    state: "normal" | "active" | "dimmed";
    selected: boolean;
    walkFocus: boolean;
  },
  "arc"
>;

/** Lets boxes and links (rendered by React Flow) report hover for the hover cards. */
interface HoverHandlers {
  enter: (target: HoverTarget, e: ReactPointerEvent<Element>) => void;
  leave: () => void;
}
const HoverContext = createContext<HoverHandlers>({ enter: () => {}, leave: () => {} });

function VariableBox({ id, data }: NodeProps<VariableNode>) {
  const hover = useContext(HoverContext);
  const connecting = useConnection((c) => c.inProgress);
  // Handles sit beside the box, not in it: the box clips its content (overflow hidden).
  return (
    <>
      {/* While a link is being drawn the whole box is a drop target (spec §7). */}
      <Handle
        type="target"
        position={Position.Left}
        className="cld-handle-target"
        isConnectableStart={false}
        style={{ pointerEvents: connecting ? "all" : "none" }}
      />
      <div
        className="cld-variable"
        data-dimmed={data.dimmed || undefined}
        data-selected={data.selected || undefined}
        data-walk-focus={data.walkFocus || undefined}
        data-locked={data.locked || undefined}
        onPointerEnter={(e) => hover.enter({ kind: "variable", id }, e)}
        onPointerLeave={hover.leave}
      >
        {data.lines.map((line, i) => (
          <span key={i} aria-hidden>
            {line}
          </span>
        ))}
        <span className="sr-only">{data.name}</span>
        {data.locked && <span className="sr-only">, locked: the assistant will not change it</span>}
      </div>
      {/* The connector dot: drag it to another box to draw a link. */}
      <Handle
        type="source"
        position={Position.Right}
        className="cld-handle-source"
        title="Drag to another variable to add a link"
      />
    </>
  );
}

function ArcLink({ id, data, markerEnd }: EdgeProps<ArcEdge>) {
  const hover = useContext(HoverContext);
  const geometry = data?.link.geometry;
  if (!data || !geometry) return null;
  const { link, state, selected, walkFocus } = data;
  return (
    <g
      className="cld-link"
      data-state={state}
      data-selected={selected || undefined}
      data-walk-focus={walkFocus || undefined}
    >
      <BaseEdge path={geometry.path} markerEnd={markerEnd} />
      {/* A larger, invisible target for clicking the sign. */}
      <circle
        className="cld-sign-hit"
        cx={geometry.signAt.x}
        cy={geometry.signAt.y}
        r={11}
        onPointerEnter={(e) => hover.enter({ kind: "link", id }, e)}
        onPointerLeave={hover.leave}
      />
      <text
        x={geometry.signAt.x}
        y={geometry.signAt.y}
        className="cld-sign"
        data-polarity={link.polarity === "+" ? "plus" : "minus"}
        textAnchor="middle"
        dominantBaseline="central"
      >
        {link.polarity === "+" ? "+" : "−"}
      </text>
      {link.delay && (
        <g className="cld-delay">
          {delayTicks(geometry).map((t, i) => (
            <line key={i} {...t} />
          ))}
          {/* Hovering the mark explains it; the sign's card has the link's details. */}
          <circle
            className="cld-delay-hit"
            cx={geometry.mid.x}
            cy={geometry.mid.y}
            r={12}
            onPointerEnter={(e) => hover.enter({ kind: "delay", id }, e)}
            onPointerLeave={hover.leave}
          />
        </g>
      )}
    </g>
  );
}

/** Canvas width the inspector covers: panel width, React Flow's panel margin and a gap. */
const INSPECTOR_ROOM = 300 + 15 + 15;
/** Room kept around revealed boxes (flow pixels). */
const REVEAL_ROOM = 24;
/** Zoom limits of the canvas; reveal never zooms past them. */
const MIN_ZOOM = 0.2;
/** Canvas width the loop legend covers: its width, React Flow's panel margin and a gap. */
const LEGEND_ROOM = 280 + 15 + 15;
/** Below this canvas width, keeping the legend's room free would leave too little. */
const WIDE_CANVAS = 900;
/**
 * The first view (and the fit button): the whole diagram with room for arcs, signs and
 * the legend, never zoomed in past 125% so text keeps about the same size everywhere.
 */
function fitOptions(canvasWidth: number): FitViewOptions {
  // Room for arcs bulging past the boxes and for the signs beside them.
  const edge = "56px";
  const right = canvasWidth >= WIDE_CANVAS ? `${LEGEND_ROOM + 16}px` : edge;
  return { padding: { top: edge, bottom: edge, left: edge, right }, maxZoom: 1.25 };
}

/** Pause before a hover card opens, so passing the pointer over the canvas stays quiet. */
const HOVER_DELAY_MS = 350;

const nodeTypes = { variable: VariableBox };
const edgeTypes = { arc: ArcLink };

/**
 * Canvas: variables, arc links with signs and delays, loop markers and legend.
 * Boxes can be dragged; a finished drag is reported as a moveVariable command.
 * Clicking a box or link selects it and opens the inspector in place of the legend.
 */
export function DiagramCanvas({
  diagram,
  onCommands,
  onNote,
  onDraggingChange,
  onTidy,
}: {
  diagram: Diagram;
  onCommands: (commands: Command[]) => void;
  /** Tidy up: lays the whole diagram out again as one undoable step. */
  onTidy: () => void;
  /** Shows a short message under the canvas, e.g. why a link cannot be drawn. */
  onNote: (text: string, tone: "info" | "error") => void;
  /** Told when a drag starts and ends, so undo can wait until the box is dropped. */
  onDraggingChange?: (dragging: boolean) => void;
}) {
  // Chosen once: the canvas only renders in the browser (the page opens the saved
  // diagram first), and the first view is fitted once.
  const [fitViewOptions] = useState(() => fitOptions(window.innerWidth));
  // On a narrow canvas the open legend would cover the diagram; it starts folded.
  const [narrow] = useState(() => window.innerWidth < WIDE_CANVAS);
  // Loops depend on structure only: drags, moves and their undo re-draw geometry
  // without re-finding loops. The key stands in for `diagram` on purpose.
  const structure = structureKey(diagram);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const analysis = useMemo(() => analyseView(diagram), [structure]);
  const [drag, setDrag] = useState<{ id: string; position: Cell } | null>(null);
  const dragging = drag !== null;
  useEffect(() => onDraggingChange?.(dragging), [dragging, onDraggingChange]);
  const shown = useMemo(
    () => (drag ? withPosition(diagram, drag.id, drag.position) : diagram),
    [diagram, drag],
  );
  const view = useMemo(() => buildView(shown, analysis), [shown, analysis]);
  const [selection, setSelection] = useState<Selection>(null);
  // An undo can remove the selected element (or break the selected loop); then
  // nothing is selected.
  const exists = (s: NonNullable<Selection>) =>
    s.kind === "variable"
      ? !!getOwn(diagram.variables, s.id)
      : s.kind === "link"
        ? !!getOwn(diagram.links, s.id)
        : view.loops.some((l) => l.key === s.id);
  const selected = selection && exists(selection) ? selection : null;
  const selectedLoop = selected?.kind === "loop" ? selected.id : null;
  // Spec §7: double-click empty canvas to add a variable; double-click a box to rename.
  // The draft lives in flow coordinates, so it stays on its spot when the view moves.
  const [draft, setDraft] = useState<{ id: number; flow: Point } | null>(null);
  // A rename request names its variable, so it never focuses another box's field.
  const [focusName, setFocusName] = useState<{ id: string; n: number } | null>(null);
  const startDraft = (e: React.MouseEvent) => {
    if (!flow.current) return;
    if (!(e.target as Element).classList.contains("react-flow__pane")) return;
    setSelection(null);
    setDraft((d) => ({
      id: (d?.id ?? 0) + 1,
      flow: flow.current!.screenToFlowPosition({ x: e.clientX, y: e.clientY }),
    }));
  };
  const submitDraft = (raw: string): string | null => {
    if (!draft) return null;
    const created = newVariable(diagram, raw, draft.flow);
    if ("error" in created) return created.error;
    setDraft(null);
    if ("commands" in created) {
      onCommands(created.commands);
      selectNew({ kind: "variable", id: created.id });
    }
    return null;
  };

  // Read by the keyboard handler below, which is set up once.
  const deleteSelectedRef = useRef<() => boolean>(() => false);
  const deleteSelected = () => {
    if (selected?.kind === "variable")
      onCommands([{ op: "removeVariable", variable: selected.id }]);
    else if (selected?.kind === "link") onCommands([{ op: "removeLink", link: selected.id }]);
    else return false;
    // The inspector closes with its element: keep focus on the canvas, not <body>.
    canvasRef.current?.focus({ preventScroll: true });
    return true;
  };
  useEffect(() => {
    deleteSelectedRef.current = deleteSelected;
  });
  /** Clicking a loop (marker or legend) selects it; clicking it again closes the inspector. */
  const toggleLoop = (key: string) =>
    selected?.kind === "loop" && selected.id === key
      ? setSelection(null)
      : select({ kind: "loop", id: key });

  // Selecting opens the inspector over the canvas's right side; move the selection
  // into the free area if the panel would cover it (spec §7).
  const flow = useRef<ReactFlowInstance<VariableNode, ArcEdge> | null>(null);
  const onInit = useCallback((instance: ReactFlowInstance<VariableNode, ArcEdge>) => {
    flow.current = instance;
  }, []);
  // After Tidy up the boxes land elsewhere: fit the view once the new layout is drawn.
  const fitAfterTidy = useRef(false);
  const fitTidied = useCallback(() => {
    if (!fitAfterTidy.current) return;
    fitAfterTidy.current = false;
    void flow.current?.fitView({ ...fitViewOptions, duration: 300 });
  }, [fitViewOptions]);
  useEffect(fitTidied, [diagram, fitTidied]);
  const reveal = (next: NonNullable<Selection>) => {
    const canvas = canvasRef.current;
    const ids =
      next.kind === "variable"
        ? [next.id]
        : next.kind === "link"
          ? [getOwn(diagram.links, next.id)?.from, getOwn(diagram.links, next.id)?.to]
          : (view.loops.find((l) => l.key === next.id)?.variables ?? []);
    const rects = view.variables.filter((v) => ids.includes(v.id)).map((v) => v.rect);
    // A link's arc bulges away from its boxes: include its midpoint.
    const mid = next.kind === "link" && view.links.find((l) => l.id === next.id)?.geometry?.mid;
    if (mid) rects.push({ x: mid.x, y: mid.y, width: 0, height: 0 });
    if (!flow.current || !canvas || rects.length === 0) return;
    const x = Math.min(...rects.map((r) => r.x)) - REVEAL_ROOM;
    const y = Math.min(...rects.map((r) => r.y)) - REVEAL_ROOM;
    const bounds = {
      x,
      y,
      width: Math.max(...rects.map((r) => r.x + r.width)) + REVEAL_ROOM - x,
      height: Math.max(...rects.map((r) => r.y + r.height)) + REVEAL_ROOM - y,
    };
    const target = revealViewport(
      bounds,
      flow.current.getViewport(),
      { width: canvas.clientWidth, height: canvas.clientHeight },
      INSPECTOR_ROOM,
      MIN_ZOOM,
    );
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (target) void flow.current.setViewport(target, { duration: still ? 0 : 300 });
  };
  const select = (next: NonNullable<Selection>) => {
    setSelection(next);
    setFocusName(null);
    reveal(next);
  };
  // A just-created element is not in `view` yet: reveal it after the next render.
  const pendingReveal = useRef<NonNullable<Selection> | null>(null);
  const selectNew = (next: NonNullable<Selection>) => {
    setSelection(next);
    pendingReveal.current = next;
  };
  useEffect(() => {
    const next = pendingReveal.current;
    if (next && exists(next)) {
      pendingReveal.current = null;
      reveal(next);
    }
  });
  // The Escape handler below also dismisses a hover card (WCAG 1.4.13); hideCard is
  // defined further down, so the handler reaches it through this ref.
  const hideCardRef = useRef<() => void>(() => {});
  // Closing the inspector hands focus back to the canvas instead of dropping it on <body>.
  const canvasRef = useRef<HTMLDivElement>(null);
  const closeInspector = useCallback(() => {
    setSelection(null);
    canvasRef.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const onCanvas = (target: EventTarget | null) =>
      target === document.body ||
      (target instanceof Element &&
        !!canvasRef.current?.contains(target) &&
        !target.closest("button, input, select, textarea, [contenteditable]"));
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === "Escape") {
        hideCardRef.current();
        if (!isTextField(e.target)) closeInspector();
      }
      // Spec §7: Delete (or Backspace) removes the selected box or link, but only when
      // focus is on the canvas itself: on a checkbox or button it would be a surprise.
      const modified = e.metaKey || e.ctrlKey || e.altKey || e.shiftKey;
      if ((e.key === "Delete" || e.key === "Backspace") && !modified && onCanvas(e.target)) {
        if (deleteSelectedRef.current()) e.preventDefault();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [closeInspector]);
  const [hovered, setHovered] = useState<string | null>(null);
  // The loop-walk step hovered or focused in the inspector; only while its loop is selected.
  const [walkFocus, setWalkFocus] = useState<WalkStep | null>(null);
  const focusLoop = view.loops.find((l) => l.key === selectedLoop);
  const focusStep = walkFocus && focusLoop?.variables.includes(walkFocus.id) ? walkFocus : null;
  const hoveredKey = view.loops.some((l) => l.key === hovered) ? hovered : null;
  const active = hoveredKey ?? selectedLoop;
  const names = useMemo(() => new Map(view.variables.map((v) => [v.id, v.name])), [view]);
  // The behavior line for the loops panel (#70): from the live diagram, since it quotes
  // variable names and delays, neither of which the cached analysis depends on.
  const coaching = useMemo(
    () => coachingFor(diagram, view.loops, view.complete)?.sentence,
    [diagram, view.loops, view.complete],
  );

  // Hover cards (spec §7): mouse only, after a short pause; switching between targets
  // while a card is open is instant. Never for the selected element or during a drag.
  const [card, setCard] = useState<{
    target: HoverTarget;
    rect: Rect;
    container: { width: number; height: number };
  } | null>(null);
  const openTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const cardShown = useRef(false);
  const moving = useRef(false);
  const hideCard = useCallback(() => {
    clearTimeout(openTimer.current);
    cardShown.current = false;
    setCard(null);
  }, []);
  useEffect(() => {
    hideCardRef.current = hideCard;
  }, [hideCard]);
  const hoverHandlers = useMemo<HoverHandlers>(
    () => ({
      enter: (target, e) => {
        // No cards on touch, while a button is held (drag starts) or while the view moves.
        if (e.pointerType === "touch" || e.buttons !== 0 || moving.current) return;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const box = canvas.getBoundingClientRect();
        const r = e.currentTarget.getBoundingClientRect();
        const next = {
          target,
          rect: { x: r.x - box.x, y: r.y - box.y, width: r.width, height: r.height },
          container: { width: canvas.clientWidth, height: canvas.clientHeight },
        };
        clearTimeout(openTimer.current);
        const show = () => {
          cardShown.current = true;
          setCard(next);
        };
        if (cardShown.current) show();
        else openTimer.current = setTimeout(show, HOVER_DELAY_MS);
      },
      // Leaving clears the card; entering another target right after re-shows it at once.
      leave: () => {
        clearTimeout(openTimer.current);
        setCard(null);
        openTimer.current = setTimeout(() => (cardShown.current = false), HOVER_DELAY_MS);
      },
    }),
    [],
  );
  useEffect(() => () => clearTimeout(openTimer.current), []);
  // A hovered element that disappears (deleted, loop broken) sends no pointerleave:
  // drop its card so an undo cannot bring it back at a stale spot.
  const cardGone = card !== null && hoverCard(diagram, view.loops, card.target) === null;
  if (cardGone) setCard(null);
  const cardContent =
    card &&
    !dragging &&
    !(selected && selected.kind === card.target.kind && selected.id === card.target.id)
      ? hoverCard(diagram, view.loops, card.target)
      : null;

  const nodes = useMemo<VariableNode[]>(() => {
    const activeLoop = view.loops.find((l) => l.key === active);
    return view.variables.map((v) => ({
      id: v.id,
      type: "variable",
      position: { x: v.rect.x, y: v.rect.y },
      width: v.rect.width,
      height: v.rect.height,
      // Sizes are known up front. Passing them keeps React Flow from treating rebuilt
      // nodes as unmeasured, which would unmount every link until it measured again.
      measured: { width: v.rect.width, height: v.rect.height },
      selectable: false,
      data: {
        name: v.name,
        lines: v.lines,
        dimmed: !!activeLoop && !activeLoop.variables.includes(v.id),
        selected: selected?.kind === "variable" && selected.id === v.id,
        walkFocus: focusStep?.id === v.id,
        locked: v.locked,
      },
    }));
  }, [view, active, selected, focusStep]);

  const edges = useMemo<ArcEdge[]>(
    () =>
      view.links.map((l) => ({
        id: l.id,
        type: "arc",
        source: l.from,
        target: l.to,
        selectable: false,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 16,
          height: 16,
          color: "var(--cld-link)",
        },
        data: {
          link: l,
          state: !active ? "normal" : l.loopKeys.includes(active) ? "active" : "dimmed",
          selected: selected?.kind === "link" && selected.id === l.id,
          walkFocus: focusStep?.via === l.id,
        },
      })),
    [view, active, selected, focusStep],
  );

  return (
    <HoverContext.Provider value={hoverHandlers}>
      <div
        ref={canvasRef}
        tabIndex={-1}
        className="cld-canvas"
        role="region"
        aria-label="Diagram canvas"
        onDoubleClick={startDraft}
      >
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          snapToGrid
          snapGrid={[GRID, GRID]}
          // The preview follows React Flow's position changes rather than onNodeDrag: an
          // aborted drag (a second finger on a touchscreen) sends "dragging: false" but
          // no onNodeDragStop, and must still clear the preview.
          onNodesChange={(changes) => {
            for (const change of changes) {
              if (change.type !== "position") continue;
              if (!change.dragging) {
                setDrag(null);
                continue;
              }
              if (!change.position) continue;
              const position = snapToCell(change.position);
              setDrag((current) =>
                current?.id === change.id &&
                current.position.col === position.col &&
                current.position.row === position.row
                  ? current
                  : { id: change.id, position },
              );
            }
          }}
          onNodeDragStop={(_, node) => {
            setDrag(null);
            const command = moveCommand(diagram, node.id, node.position);
            if (command) onCommands([command]);
          }}
          onNodeClick={(_, node) => select({ kind: "variable", id: node.id })}
          onNodeDoubleClick={(_, node) => {
            select({ kind: "variable", id: node.id });
            setFocusName((f) => ({ id: node.id, n: (f?.n ?? 0) + 1 }));
          }}
          onEdgeClick={(event, edge) => {
            const onSign = (event.target as Element).closest(".cld-sign-hit, .cld-sign");
            const link = getOwn(diagram.links, edge.id);
            // event.detail > 1: the second click of a double-click only selects, never flips.
            const toggle =
              event.detail === 1 && selected?.kind === "link" && selected.id === edge.id;
            if (onSign && link && toggle) {
              const polarity = link.polarity === "+" ? "-" : "+";
              onCommands([{ op: "updateLink", link: edge.id, polarity }]);
            } else select({ kind: "link", id: edge.id });
          }}
          onPaneClick={() => setSelection(null)}
          onMoveStart={() => {
            moving.current = true;
            hideCard();
          }}
          onMoveEnd={() => (moving.current = false)}
          onNodeDragStart={hideCard}
          connectionRadius={24}
          // Links are drawn by dragging; a click on the dot must not start a half-made link.
          connectOnClick={false}
          isValidConnection={(c) => c.source !== c.target}
          connectionLineStyle={{ stroke: "var(--accent)", strokeWidth: 2, strokeDasharray: "5 4" }}
          onConnectStart={hideCard}
          onConnect={({ source, target }) => {
            const created = newLink(diagram, source, target);
            if ("error" in created) onNote(created.error, "error");
            else {
              onCommands(created.commands);
              selectNew({ kind: "link", id: created.id });
            }
          }}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          // Double-click is reserved for creating and renaming variables (spec §7), not zoom.
          zoomOnDoubleClick={false}
          onInit={onInit}
          fitView
          fitViewOptions={fitViewOptions}
          minZoom={MIN_ZOOM}
        >
          <Background variant={BackgroundVariant.Dots} gap={GRID} size={1.2} />
          <Controls showInteractive={false} fitViewOptions={fitViewOptions}>
            <ControlButton
              onClick={() => {
                fitAfterTidy.current = true;
                onTidy();
                // An already tidy diagram does not change: fit anyway, and clear the flag.
                setTimeout(fitTidied, 0);
              }}
              title="Tidy up the layout"
              aria-label="Tidy up the layout"
            >
              <svg viewBox="0 0 16 16" aria-hidden>
                <rect x="1.5" y="1.5" width="5" height="5" rx="1" />
                <rect x="9.5" y="1.5" width="5" height="5" rx="1" />
                <rect x="1.5" y="9.5" width="5" height="5" rx="1" />
                <rect x="9.5" y="9.5" width="5" height="5" rx="1" />
              </svg>
            </ControlButton>
          </Controls>
          <ViewportPortal>
            {visibleMarkers(view.markers, active).map((m) => {
              const text = m.label || (m.type === "R" ? "Reinforcing" : "Balancing");
              return (
                <button
                  key={m.key}
                  type="button"
                  className="cld-marker"
                  data-type={m.type}
                  data-active={m.key === active || undefined}
                  style={{ transform: `translate(-50%, -50%) translate(${m.at.x}px, ${m.at.y}px)` }}
                  onMouseEnter={() => setHovered(m.key)}
                  onMouseLeave={() => setHovered(null)}
                  onPointerEnter={(e) => hoverHandlers.enter({ kind: "loop", id: m.key }, e)}
                  onPointerLeave={hoverHandlers.leave}
                  onFocus={() => setHovered(m.key)}
                  onBlur={() => setHovered(null)}
                  onClick={() => toggleLoop(m.key)}
                  aria-pressed={m.key === selectedLoop}
                  aria-label={`${[text, m.name].filter(Boolean).join(" ")}, ${m.type === "R" ? "reinforcing" : "balancing"} loop, turns ${m.clockwise ? "clockwise" : "counter-clockwise"}`}
                >
                  {text} <span aria-hidden>{m.clockwise ? "⟳" : "⟲"}</span>
                </button>
              );
            })}
          </ViewportPortal>
          <Panel position="top-right">
            {selected ? (
              <Inspector
                diagram={diagram}
                selection={selected}
                loops={view.loops}
                onCommands={onCommands}
                onClose={closeInspector}
                onWalkFocus={setWalkFocus}
                focusName={focusName}
                onSelectLoop={(key) => select({ kind: "loop", id: key })}
                onDelete={deleteSelected}
              />
            ) : (
              <LoopLegend
                startCollapsed={narrow}
                loops={view.loops}
                complete={view.complete}
                coaching={coaching}
                hasDelays={view.links.some((l) => l.delay)}
                names={names}
                active={active}
                pinned={selectedLoop}
                onHover={setHovered}
                onTogglePin={toggleLoop}
              />
            )}
          </Panel>
          {view.variables.length > 0 && (
            <Panel position="bottom-center">
              <GestureHints />
            </Panel>
          )}
          {draft && (
            <NewVariableField
              key={draft.id}
              at={draft.flow}
              onSubmit={submitDraft}
              onCancel={() => setDraft(null)}
            />
          )}
          {/* Inside React Flow, so the inspector and legend panels stay on top of it. */}
          {card && cardContent && (
            <HoverCard content={cardContent} target={card.rect} container={card.container} />
          )}
        </ReactFlow>
        {view.variables.length === 0 && !draft && (
          <p className="cld-empty-hint">
            Double-click anywhere to add your first variable.
            <br />
            Then drag the dot on its edge to another variable to draw a link.
          </p>
        )}
      </div>
    </HoverContext.Provider>
  );
}
