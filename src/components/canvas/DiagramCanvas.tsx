"use client";

import {
  Background,
  BackgroundVariant,
  BaseEdge,
  Controls,
  Handle,
  MarkerType,
  Panel,
  Position,
  ReactFlow,
  ViewportPortal,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useMemo, useState } from "react";
import { buildView, type LinkView } from "@/canvas/view";
import { GRID } from "@/layout/grid";
import { visibleMarkers } from "@/layout/markers";
import type { Diagram } from "@/model/schema";
import { LoopLegend } from "./LoopLegend";

type VariableNode = Node<{ lines: string[]; dimmed: boolean }, "variable">;
type ArcEdge = Edge<{ link: LinkView; state: "normal" | "active" | "dimmed" }, "arc">;

function VariableBox({ data }: NodeProps<VariableNode>) {
  return (
    <div
      className="cld-variable"
      data-dimmed={data.dimmed || undefined}
      title={data.lines.join(" ")}
    >
      <Handle type="target" position={Position.Top} className="cld-handle" isConnectable={false} />
      {data.lines.map((line, i) => (
        <span key={i}>{line}</span>
      ))}
      <Handle
        type="source"
        position={Position.Bottom}
        className="cld-handle"
        isConnectable={false}
      />
    </div>
  );
}

function ArcLink({ data, markerEnd }: EdgeProps<ArcEdge>) {
  const geometry = data?.link.geometry;
  if (!data || !geometry) return null;
  const { link, state } = data;
  const tick = (offset: number) => {
    const ux = Math.cos(geometry.midAngle);
    const uy = Math.sin(geometry.midAngle);
    const cx = geometry.mid.x + ux * offset;
    const cy = geometry.mid.y + uy * offset;
    return { x1: cx - uy * 7, y1: cy + ux * 7, x2: cx + uy * 7, y2: cy - ux * 7 };
  };
  return (
    <g className="cld-link" data-state={state}>
      <BaseEdge path={geometry.path} markerEnd={markerEnd} />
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
          <line {...tick(-3)} />
          <line {...tick(3)} />
        </g>
      )}
    </g>
  );
}

const nodeTypes = { variable: VariableBox };
const edgeTypes = { arc: ArcLink };

/** Read-only canvas: variables, arc links with signs and delays, loop markers and legend. */
export function DiagramCanvas({ diagram }: { diagram: Diagram }) {
  const view = useMemo(() => buildView(diagram), [diagram]);
  const [hovered, setHovered] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const active = hovered ?? pinned;
  const activeLoop = view.loops.find((l) => l.key === active);

  const nodes: VariableNode[] = view.variables.map((v) => ({
    id: v.id,
    type: "variable",
    position: { x: v.rect.x, y: v.rect.y },
    width: v.rect.width,
    height: v.rect.height,
    draggable: false,
    selectable: false,
    data: { lines: v.lines, dimmed: !!activeLoop && !activeLoop.variables.includes(v.id) },
  }));

  const edges: ArcEdge[] = view.links.map((l) => ({
    id: l.id,
    type: "arc",
    source: l.from,
    target: l.to,
    selectable: false,
    markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16, color: "var(--cld-link)" },
    data: {
      link: l,
      state: !active ? "normal" : l.loopKeys.includes(active) ? "active" : "dimmed",
    },
  }));

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      nodesDraggable={false}
      nodesConnectable={false}
      elementsSelectable={false}
      fitView
      fitViewOptions={{ padding: 0.15 }}
      minZoom={0.2}
    >
      <Background variant={BackgroundVariant.Dots} gap={GRID} size={1.2} />
      <Controls showInteractive={false} />
      <ViewportPortal>
        {visibleMarkers(view.markers, active).map((m) => (
          <button
            key={m.key}
            type="button"
            className="cld-marker"
            data-type={m.type}
            data-active={m.key === active || undefined}
            style={{ transform: `translate(-50%, -50%) translate(${m.at.x}px, ${m.at.y}px)` }}
            onMouseEnter={() => setHovered(m.key)}
            onMouseLeave={() => setHovered(null)}
            onClick={() => setPinned((p) => (p === m.key ? null : m.key))}
            title={m.name ?? m.label}
          >
            {m.label} {m.clockwise ? "⟳" : "⟲"}
          </button>
        ))}
      </ViewportPortal>
      <Panel position="top-right">
        <LoopLegend
          loops={view.loops}
          complete={view.complete}
          names={new Map(view.variables.map((v) => [v.id, v.name]))}
          active={active}
          pinned={pinned}
          onHover={setHovered}
          onTogglePin={(key) => setPinned((p) => (p === key ? null : key))}
        />
      </Panel>
    </ReactFlow>
  );
}
