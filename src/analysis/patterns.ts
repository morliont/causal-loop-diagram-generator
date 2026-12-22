import { getOwn } from "@/model/records";
import type { Diagram } from "@/model/schema";
import { behaviorHint } from "./behavior";
import type { Loop, LoopType } from "./loops";

/**
 * Pattern library: which behavior a loop structure tends to produce, said in plain
 * words about the diagram's own variables.
 *
 * Concepts, not text, come from two sources. Every sentence and story below is written
 * from scratch; only the standard vocabulary in `name` is shared, and that is shown
 * only when the person asks what a shape is called.
 * - Donella H. Meadows, "Thinking in Systems: A Primer" (2008): the behavior modes
 *   (growth, goal-seeking, oscillation, overshoot, S-shaped growth) and the system
 *   archetype vocabulary behind these shapes.
 * - Reinholtz, Shahroudi and Lawrence, "LLM-Powered, Expert-Refined Causal Loop
 *   Diagraming via Pipeline Algebra", Systems 2025, 13(9):784 (CC BY): their expert
 *   reviewer's main complaint about machine-drafted diagrams was that they miss
 *   best-practice patterns. This library is the answer to that complaint.
 *
 * Extending it is a data edit: add an entry to PATTERNS. Its `signature` says which
 * loop types and delays it needs, its `sentence` is a template over the placeholders
 * that `renderSentence` fills, and its `stories` are short real-life examples. Entries
 * are tried in order and the first signature that fits wins, so keep narrow shapes
 * above wide ones. Patterns describe behavior shapes, never amounts or timing.
 */

/** A loop as the pattern layer reads it: its type, its variables' names, its delay. */
export interface LoopShape {
  type: LoopType;
  /** The loop's variable names, in loop order. */
  names: string[];
  /** The ends of one delayed link inside the loop, when the loop has a delayed link. */
  delayedLink?: { from: string; to: string };
}

/**
 * What a pattern needs from a structure. Every field must hold for the pattern to fit.
 */
export interface Signature {
  /** The structure must have at least one of this type ("some") or none of it. */
  reinforcing: "none" | "some";
  balancing: "none" | "some";
  /** Whether a delay inside a loop of one type is required ("some") or ruled out ("none"). */
  delayIn?: { type: LoopType; presence: "some" | "none" };
}

export interface Pattern {
  /** Stable id, for tests and logs. */
  id: string;
  /** The standard systems-thinking name, for a person who asks what this is called. */
  name: string;
  signature: Signature;
  /**
   * The template the assistant paraphrases, with the placeholders `renderSentence`
   * fills. Null when the coarse one-sided hint from `behavior.ts` (#68) already says
   * this shape's behavior, so the person is never told the same thing twice.
   */
  sentence: string | null;
  /**
   * One to three short real-life examples; the assistant may retell one in its own
   * words when an example helps more than a question.
   */
  stories: string[];
}

export const PATTERNS: readonly Pattern[] = [
  {
    id: "overshoot",
    name: "overshoot and collapse",
    signature: {
      reinforcing: "some",
      balancing: "some",
      delayIn: { type: "B", presence: "some" },
    },
    sentence:
      "This shape usually climbs past the level it is aiming for and then falls hard: {growth} keeps going, because the pushback at {delay} only arrives later. Worth asking what happens after the fall: does it stay down, or does the climb start again?",
    stories: [
      "A city adds lanes to a jammed road: the trip gets faster, so more people drive, and the congestion comes back worse than before, because the traffic that would have held it back takes years to build.",
      "A late-night takeaway order feels cheap at the time; the bill lands weeks later, after the spending has already carried on past the budget.",
    ],
  },
  {
    id: "limits-to-growth",
    name: "limits to growth",
    signature: {
      reinforcing: "some",
      balancing: "some",
      delayIn: { type: "B", presence: "none" },
    },
    sentence:
      "This shape usually climbs fast and then flattens out: {growth} gets going, then {brake} catches up and sets a ceiling. Worth asking what sets that ceiling, and whether the person wants it there.",
    stories: [
      "A support team clears its backlog faster, so it is handed more of the product to own: the extra load eats the gain and the queue settles back where it started.",
      "A side project speeds up until its own codebase is heavy enough that every new feature takes longer than the last one.",
    ],
  },
  {
    id: "oscillation",
    name: "oscillation",
    signature: {
      reinforcing: "none",
      balancing: "some",
      delayIn: { type: "B", presence: "some" },
    },
    sentence:
      "This shape usually swings around its target instead of settling on it: {brake} goes past it before it comes back. Worth asking whether the swings are getting smaller or wider each time.",
    stories: [
      "A company hires freshers to keep up with demand; mentoring them pulls seniors off the work, output dips, so it hires again, and headcount keeps swinging around what the work actually needs.",
      "One late lie-in to catch up on sleep pushes the next night later, so bedtimes keep swinging past the hour that was intended.",
    ],
  },
  {
    id: "goal-seeking",
    name: "goal-seeking",
    signature: {
      reinforcing: "none",
      balancing: "some",
      delayIn: { type: "B", presence: "none" },
    },
    // Every loop balances and corrects immediately: the #68 hint already says it.
    sentence: null,
    stories: [
      "A household pays itself back into a one-month buffer after any big bill: the balance always returns to the same level.",
      "A shop reorders whenever the shelf looks thin, so stock hovers around whatever level the shelf plan sets.",
    ],
  },
  {
    id: "runaway",
    name: "reinforcing growth with no limiting loop",
    signature: { reinforcing: "some", balancing: "none" },
    // Nothing balances at all: the #68 hint already says it.
    sentence: null,
    stories: [
      "A post goes viral: more followers bring more sharing, more sharing brings more followers, and nothing has been drawn yet that caps it.",
      "Worry about a deadline buys longer hours, longer hours make the work worse, and the worse work feeds the worry.",
    ],
  },
];

/** At most this many names in one chain, so a sentence stays readable. */
const MAX_CHAIN = 4;

/** Collapses whitespace so a name cannot forge a line of the response. */
const flat = (text: string) => text.replace(/\s+/g, " ").trim();

const chain = (names: string[]) =>
  names.length <= MAX_CHAIN
    ? names.join(" → ")
    : `${names.slice(0, MAX_CHAIN).join(" → ")} and ${names.length - MAX_CHAIN} more`;

/**
 * The pattern layer's view of a diagram's loops: type, variable names in loop order,
 * and the delayed link inside each loop, if it has one. Titles, descriptions,
 * positions and explanations are never read.
 */
export function loopShapes(d: Diagram, loops: readonly Loop[]): LoopShape[] {
  const nameOf = (id: string) => flat(getOwn(d.variables, id)?.name ?? id);
  return loops.map((loop) => {
    const delayed = loop.links
      .map((id) => getOwn(d.links, id))
      .find((link) => link !== undefined && link.delay);
    return {
      type: loop.type,
      names: loop.variables.map(nameOf),
      ...(delayed ? { delayedLink: { from: nameOf(delayed.from), to: nameOf(delayed.to) } } : {}),
    };
  });
}

/** Whether a structure has the loop types and delays a signature asks for. */
function fits(signature: Signature, shapes: readonly LoopShape[]): boolean {
  const has = (type: LoopType) => shapes.some((loop) => loop.type === type);
  if (has("R") !== (signature.reinforcing === "some")) return false;
  if (has("B") !== (signature.balancing === "some")) return false;
  const { delayIn } = signature;
  if (delayIn === undefined) return true;
  const delayed = shapes.some((loop) => loop.type === delayIn.type && loop.delayedLink);
  return delayed === (delayIn.presence === "some");
}

/** What each placeholder in a sentence template stands for, when the structure has it. */
function placeholders(shapes: readonly LoopShape[]): Record<string, string | undefined> {
  const growth = shapes.find((loop) => loop.type === "R");
  const brake = shapes.find((loop) => loop.type === "B");
  const delay = brake?.delayedLink;
  return {
    growth: growth === undefined ? undefined : chain(growth.names),
    brake: brake === undefined ? undefined : chain(brake.names),
    delay: delay === undefined ? undefined : `${delay.from} → ${delay.to}`,
  };
}

/**
 * Fills a pattern's sentence for a structure, or undefined when the template needs
 * something the structure does not have (a loop type or a delayed link).
 */
export function renderSentence(pattern: Pattern, shapes: readonly LoopShape[]): string | undefined {
  if (pattern.sentence === null) return undefined;
  const values = placeholders(shapes);
  let missing = false;
  const text = pattern.sentence.replace(/\{(\w+)\}/g, (_, key: string) => {
    const value = values[key];
    if (value === undefined) {
      missing = true;
      return "";
    }
    return value;
  });
  return missing ? undefined : text;
}

/** The first pattern whose signature fits the structure. */
export function patternFor(shapes: readonly LoopShape[]): Pattern | undefined {
  return PATTERNS.find((pattern) => fits(pattern.signature, shapes));
}

export interface Coaching {
  pattern: Pattern;
  /** The one behavior line for this diagram, in plain words about its own variables. */
  sentence: string;
}

/**
 * The behavior line for a diagram: the pattern whose signature fits, said about this
 * diagram's variables, or the coarse one-sided hint (#68) when the pattern's sentence
 * is null. Undefined with no loops yet, and when the loop search stopped at a cap —
 * loops still missing could change the shape.
 */
export function coachingFor(
  d: Diagram,
  loops: readonly Loop[],
  complete = true,
): Coaching | undefined {
  if (!complete || loops.length === 0) return undefined;
  const shapes = loopShapes(d, loops);
  const pattern = patternFor(shapes);
  if (pattern === undefined) return undefined;
  const sentence =
    pattern.sentence === null ? behaviorHint(loops, complete) : renderSentence(pattern, shapes);
  return sentence === undefined ? undefined : { pattern, sentence };
}
