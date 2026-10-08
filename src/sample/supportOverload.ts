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
  {
    op: "addVariable",
    tempId: "t1",
    name: "Customers",
    description: "How many customers use the product",
  },
  {
    op: "addVariable",
    tempId: "t2",
    name: "Support tickets",
    description: "How many questions and problems reach the support team each week",
  },
  {
    op: "addVariable",
    tempId: "t3",
    name: "Wait time",
    description: "How long a customer waits for a useful answer",
  },
  {
    op: "addVariable",
    tempId: "t4",
    name: "Customer satisfaction",
    description: "How happy customers are with the product and the service",
  },
  {
    op: "addVariable",
    tempId: "t5",
    name: "Churn",
    description: "How many customers cancel each month",
  },
  {
    op: "addVariable",
    tempId: "t6",
    name: "Agent stress",
    description: "How much pressure support agents feel",
  },
  {
    op: "addVariable",
    tempId: "t7",
    name: "Agent turnover",
    description: "How many support agents leave each quarter",
  },
  {
    op: "addVariable",
    tempId: "t8",
    name: "Support capacity",
    description: "How many tickets the team can handle each week",
  },
  {
    op: "addVariable",
    tempId: "t9",
    name: "Hiring",
    description: "How many new support agents are recruited",
  },
  {
    op: "addLink",
    from: "t1",
    to: "t2",
    polarity: "+",
    explanation: "More customers bring more questions and problems.",
  },
  {
    op: "addLink",
    from: "t2",
    to: "t3",
    polarity: "+",
    explanation: "The same team has to work through a longer queue.",
  },
  {
    op: "addLink",
    from: "t3",
    to: "t4",
    polarity: "-",
    delay: true,
    explanation: "Waiting frustrates customers; the frustration builds up over weeks.",
  },
  {
    op: "addLink",
    from: "t4",
    to: "t5",
    polarity: "-",
    explanation: "Unhappy customers look for alternatives and cancel.",
  },
  {
    op: "addLink",
    from: "t5",
    to: "t1",
    polarity: "-",
    explanation: "Customers who cancel are no longer customers.",
  },
  {
    op: "addLink",
    from: "t3",
    to: "t6",
    polarity: "+",
    explanation: "Agents face impatient customers and a queue that never empties.",
  },
  {
    op: "addLink",
    from: "t6",
    to: "t7",
    polarity: "+",
    delay: true,
    explanation: "Stressed agents eventually quit, usually after months.",
  },
  {
    op: "addLink",
    from: "t7",
    to: "t8",
    polarity: "-",
    explanation: "Every agent who leaves takes experience along, and replacements need training.",
  },
  {
    op: "addLink",
    from: "t8",
    to: "t3",
    polarity: "-",
    explanation: "More agents with more experience clear the queue faster.",
  },
  {
    op: "addLink",
    from: "t3",
    to: "t9",
    polarity: "+",
    delay: true,
    explanation: "Long waits make the case for hiring, but recruiting takes time.",
  },
  {
    op: "addLink",
    from: "t9",
    to: "t8",
    polarity: "+",
    explanation: "New agents add hands to work on tickets.",
  },
  {
    op: "updateLoop",
    loop: ["t1", "t2", "t3", "t4", "t5"],
    name: "Customers walk away",
    description:
      "More customers mean longer waits, and long waits drive customers away, which holds the customer base back.",
  },
  {
    op: "updateLoop",
    loop: ["t3", "t6", "t7", "t8"],
    name: "Burnout spiral",
    description:
      "Long waits stress agents until some quit; fewer experienced agents make the waits even longer.",
  },
  {
    op: "updateLoop",
    loop: ["t3", "t9", "t8"],
    name: "Hiring relief",
    description:
      "Long waits make the team hire, and the extra capacity brings waits back down, months later.",
  },
];

/** The example diagram a first visit starts from. */
export function buildSampleDiagram(): Diagram {
  const empty = createEmptyDiagram({ id: SAMPLE_ID, now: SAMPLE_TIME });
  const { diagram, rejected } = applyBatch(empty, SAMPLE_COMMANDS, {
    source: "user",
    now: SAMPLE_TIME,
  });
  if (rejected.length > 0) throw new Error(`Sample diagram is invalid: ${rejected[0]!.reason}`);
  // The title came with the example, not from the user, so the AI may still rename it.
  return { ...tidyDiagram(diagram, findLoops(diagram)), titleSetByUser: false };
}
