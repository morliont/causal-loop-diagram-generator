import { findLoops } from "@/analysis/loops";
import { applyBatch } from "@/commands/apply";
import { tidyDiagram } from "@/layout/tidy";
import { createEmptyDiagram } from "@/model/diagram";
import type { Diagram } from "@/model/schema";

const SAMPLE_ID = "5a3f6b2e-1c4d-4e8f-9a0b-2c3d4e5f6a7b";
const SAMPLE_TIME = "2026-10-06T00:00:00.000Z";

/** A small support-team system: one balancing churn loop, a burnout spiral, hiring relief. */
export const SAMPLE_COMMANDS = [
  { op: "setTitle", title: "Support overload" },
  { op: "addVariable", tempId: "t1", name: "Customers" },
  { op: "addVariable", tempId: "t2", name: "Support tickets" },
  { op: "addVariable", tempId: "t3", name: "Wait time" },
  { op: "addVariable", tempId: "t4", name: "Customer satisfaction" },
  { op: "addVariable", tempId: "t5", name: "Churn" },
  { op: "addVariable", tempId: "t6", name: "Agent stress" },
  { op: "addVariable", tempId: "t7", name: "Agent turnover" },
  { op: "addVariable", tempId: "t8", name: "Support capacity" },
  { op: "addVariable", tempId: "t9", name: "Hiring" },
  { op: "addLink", from: "t1", to: "t2", polarity: "+" },
  { op: "addLink", from: "t2", to: "t3", polarity: "+" },
  { op: "addLink", from: "t3", to: "t4", polarity: "-", delay: true },
  { op: "addLink", from: "t4", to: "t5", polarity: "-" },
  { op: "addLink", from: "t5", to: "t1", polarity: "-" },
  { op: "addLink", from: "t3", to: "t6", polarity: "+" },
  { op: "addLink", from: "t6", to: "t7", polarity: "+", delay: true },
  { op: "addLink", from: "t7", to: "t8", polarity: "-" },
  { op: "addLink", from: "t8", to: "t3", polarity: "-" },
  { op: "addLink", from: "t3", to: "t9", polarity: "+", delay: true },
  { op: "addLink", from: "t9", to: "t8", polarity: "+" },
  { op: "nameLoop", loop: ["t1", "t2", "t3", "t4", "t5"], name: "Customers walk away" },
  { op: "nameLoop", loop: ["t3", "t6", "t7", "t8"], name: "Burnout spiral" },
  { op: "nameLoop", loop: ["t3", "t9", "t8"], name: "Hiring relief" },
];

/** The sample diagram shown on the home page until editing arrives (Plan 2b). */
export function buildSampleDiagram(): Diagram {
  const empty = createEmptyDiagram({ id: SAMPLE_ID, now: SAMPLE_TIME });
  const { diagram, rejected } = applyBatch(empty, SAMPLE_COMMANDS, {
    source: "user",
    now: SAMPLE_TIME,
  });
  if (rejected.length > 0) throw new Error(`Sample diagram is invalid: ${rejected[0]!.reason}`);
  return tidyDiagram(diagram, findLoops(diagram));
}
