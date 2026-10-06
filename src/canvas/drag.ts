import type { Command } from "@/commands/schema";
import { GRID, type Point } from "@/layout/grid";
import { getOwn } from "@/model/records";
import type { Diagram, Position } from "@/model/schema";

/** The grid cell nearest to a box's top-left corner in pixels. */
export function snapToCell(point: Point): Position {
  // `+ 0` turns -0 into 0, so a box dragged to the origin stores a plain 0.
  return { col: Math.round(point.x / GRID) + 0, row: Math.round(point.y / GRID) + 0 };
}

/**
 * A shallow copy of the diagram with one variable at another cell: the drag preview.
 * Only the moved variable is copied, so everything else keeps its identity.
 */
export function withPosition(d: Diagram, id: string, position: Position): Diagram {
  const variable = getOwn(d.variables, id);
  if (!variable) return d;
  return { ...d, variables: { ...d.variables, [id]: { ...variable, position } } };
}

/** The command that finishes a drag, or null when the box is back where it started. */
export function moveCommand(d: Diagram, id: string, topLeft: Point): Command | null {
  const variable = getOwn(d.variables, id);
  if (!variable) return null;
  const position = snapToCell(topLeft);
  if (position.col === variable.position.col && position.row === variable.position.row) return null;
  return { op: "moveVariable", variable: id, position };
}
