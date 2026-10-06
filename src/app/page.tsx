import { DiagramCanvas } from "@/components/canvas/DiagramCanvas";
import { buildSampleDiagram } from "@/sample/supportOverload";

export default function Home() {
  const diagram = buildSampleDiagram();
  return (
    <main className="flex h-dvh flex-col">
      <header className="cld-header">
        <h1>{diagram.title}</h1>
        <p>Sample diagram · read-only preview</p>
      </header>
      <div className="min-h-0 flex-1">
        <DiagramCanvas diagram={diagram} />
      </div>
    </main>
  );
}
