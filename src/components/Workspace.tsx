"use client";

import { useCallback, useState } from "react";
import { applyBatch } from "@/commands/apply";
import type { Command } from "@/commands/schema";
import { DiagramCanvas } from "@/components/canvas/DiagramCanvas";
import { buildSampleDiagram } from "@/sample/supportOverload";

/** Holds the diagram being edited. Nothing is saved yet: a reload brings back the sample. */
export function Workspace() {
  const [diagram, setDiagram] = useState(buildSampleDiagram);

  const onCommands = useCallback((commands: Command[]) => {
    setDiagram((d) => {
      const result = applyBatch(d, commands, { source: "user", now: new Date().toISOString() });
      return result.changed ? result.diagram : d;
    });
  }, []);

  return (
    <main className="flex h-dvh flex-col">
      <header className="cld-header">
        <h1>{diagram.title}</h1>
        <p>Sample diagram · drag the boxes to rearrange · changes are not saved yet</p>
      </header>
      <div className="min-h-0 flex-1">
        <DiagramCanvas diagram={diagram} onCommands={onCommands} />
      </div>
    </main>
  );
}
